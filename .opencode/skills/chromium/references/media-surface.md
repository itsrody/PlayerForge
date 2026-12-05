# Media surface on Chromium 158

The media plane has one writer: `src/shell/media.js` owns every
`HTMLMediaElement` property write in the tree. Everything else reads.

## The seven writes

| Write | Guard |
| --- | --- |
| `currentTime` (stop) | `#isReady()` |
| `currentTime` (seek) | `#canSeekNow()` + clamp |
| `currentTime` (latched scrub) | finite read + clamp (foreign gesture data) |
| `volume` | clamp 0–1 |
| `muted` | boolean flip |
| `playbackRate` (boost) | `#isReady()` |
| `playbackRate` (release) | **ungated on purpose** — a mid-hold source swap must not strand a boosted rate |

Readiness is two gates:

- `#isReady()` — `readyState >= HAVE_METADATA` (1). Timeline-independent work.
- `#canSeekNow()` — same, **plus** recognizes the MSE window (duration set,
  `readyState` still 0) where the spec's default-playback-start parking rule makes
  a restore issued there real.

`play()` logs a non-benign rejection at debug instead of rethrowing (measured
Chromium 158: no caller owns a promise surface for it — the gesture and OS-media
verbs fire and forget — and a terminal media failure already has its
`error`-event owner in the shell). Exactly two errors classify as benign:
`AbortError` (load interruption) and `NotAllowedError` (autoplay policy); those
do not even log.

## Measured engine behaviour (Chromium 158)

| Fact | Reading |
| --- | --- |
| `HTMLMediaElement.fastSeek` | **absent** — every seek class routes the one clamped precise `currentTime` write |
| `setPositionState({ position > duration })` | **throws TypeError** |
| `setPositionState({ duration: negative })` | **throws** |
| `setPositionState` zero duration / negative rate / missing position | ok |
| `timeupdate` cadence while playing | ~4 Hz (250–280 ms) |
| `timeupdate` while paused | silent (seek-injected ticks still arrive) |
| `requestPictureInPicture` | present; **gate on `pictureInPictureEnabled`** (enterprise/embed policy can disable) |
| `requestVideoFrameCallback` | present; callback carries `mediaTime` (painted frame's timeline position) |
| `cancelVideoFrameCallback` | present |
| `play()` rejection classes | only the two benign ones are reachable through the readiness gate; `NotSupportedError` needs `readyState 0`; a post-metadata decode failure leaves the promise **pending** (`MEDIA_ERR_DECODE`, no settlement over 8 s) |
| `requestPictureInPicture()` without user activation | rejects `NotAllowedError` (the gesture claim in `media.js` holds) |
| `setPositionState({ playbackRate: 0 })` | **throws TypeError** — the `sync()` zero-rate guard exists for a host that freezes the element at rate 0 |
| `volume` outside [0,1] | **throws** `IndexSizeError`; non-finite throws `TypeError` — never clamps (`nudgeVolume`'s clamp is load-bearing) |
| `currentTime` out of range | clamps a finite value; **`NaN` throws** `TypeError` (`#clampTarget`'s `isFinite` gate is load-bearing) |

The clamp in `media.js` (`currentTime < duration` cap) is therefore
*measured-necessary*, not defensive — the API rejects an overrun position.

## The Media Session bridge

`MediaSessionOwner` claims `navigator.mediaSession` and pushes state from **nine**
media events (`play`, `pause`, `playing`, `ended`, `seeked`, `durationchange`,
`ratechange`, `loadedmetadata`, `timeupdate`). There is no `visibilitychange` arm:
the set is the media element's own events, and the bridge survives a hidden tab.

- Position state is **1 s-epsilon deduped**: the 4 Hz `timeupdate` stream folds to
  ~1 browser-process write per second; duration/rate/seek/pause changes bypass the
  quantum immediately.
- The position object is **pooled scratch** (one retained object, mutated).
- Teardown clears exactly the **six** registered action handlers; `previoustrack` /
  `nexttrack` stay the page's.
- `volumechange` is **not** in the sync set. Recorded reason: `sync()` reads
  volume in neither branch and the CSS mirror writes only `--pf-media-paused`,
  which volume cannot flip — so every drag step paid two provable no-ops.
  Nine events is the shipped contract (the battery's media row pins ≤6 steady
  writes over 3 s, which is the 4 Hz-regression tripwire).

**The read direction does not exist.** `setPositionState()` has no getter
counterpart in the spec or in either engine, so progress *reads* must ride the
element's own clock (`timeupdate` + `currentTime`). Do not try to drive resume
checkpoints off the Media Session bridge; it is a write-only, lifecycle-displaced
surface.

### Metadata witnesses

Two observers feed `MediaMetadata`: a `documentElement` subtree observer for the
title, and a `poster` attribute observer on the video. Both compare a fingerprint
and only rebuild on a real change, so IPC stays at one per real change.

Folding them into the shared `onDomMutations` feed was audited and declined: the
feed is `childList`+`subtree` only, title changes arrive as `characterData`, and
widening the shared observer would turn previously silent host churn into batches
every feed consumer re-walks. The two narrow observers wake **zero** times over
400k unrelated writes (engine-side `attributeFilter` locality), and they die with
the claim's signal.

## The presented-frame crank (subtitles)

Cue scheduling is ours — no native `<track>` ever enters the list. The renderer
samples `rVFC`'s `mediaTime` (the painted frame's own timeline position) and
answers the active set from what the eye sees.

- A **paused** video idles rVFC outright, so paused seeks carry their own `seeked`
  rider.
- Playing cadence is **content fps**, not display rate: measured 50 rVFC fires vs
  241 rAF ticks across a 2 s play window on a 120 Hz display.
- The rAF pump was chosen for scrubbing on that evidence: 30 pipelined paused-seek
  writes over 500 ms landed as **one** `seeked` + **one** presentation callback
  (the UA coalesces burst seeks), while rAF held 60 commit ticks over the same
  window. So seek commits ride rAF; *presentation* tracking rides rVFC.

## Newer milestone surfaces (above the floor)

- **158 (floor):** media element pseudo-classes `:playing`, `:paused`,
  `:seeking`, `:buffering`, `:stalled`, `:muted`, `:volume-locked`. The sheet does
  not use them; the shipped paused styling is the `--pf-media-paused` custom
  property written by the CSS-var syncer. Switching would be a redesign, not a fix.
- **158 (floor):** OfflineAudioContext incremental rendering (`suspend`/`resume`).
  No consumer.
- **159:** `MediaSession.setMicrophoneActive()` / `setCameraActive()` return
  promises. No consumer.
- **160:** Canvas2D tone mapping, enhanced `TextMetrics`, shared AudioWorklet
  `MessagePort`. No consumer.

## Harness notes for media rows

- The fixture server must answer **Range** requests (206). A non-rangeable stream
  silently discards `currentTime` writes and every media row lies.
- Real autoplay policy applies: seed `muted` or a user gesture before asserting
  playback, and treat `NotAllowedError` as the benign class it is.
- A real driver click carries user activation; a script `requestFullscreen()` does
  not. (Trusted key/click input is the way to reach real fullscreen headless.)
