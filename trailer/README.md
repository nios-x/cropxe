# The trailer

`out/cropxe-trailer.mp4`: 53 seconds, 1080p at 60 frames per second, with sound.

Everything in it is the game itself. The real client and the real server code run together in one
page on a clock that only moves when a frame is done, so the footage is smooth on any computer and
the same every time. The music is synthesised from the cut; the effects are the game's own sounds,
recorded with each take.

## Making it again

Needs Node, Chrome, `ffmpeg`, and `npm install` in `frontend/`.

```sh
cd trailer
node capture/shoot.mjs --still 0.5,1.5 rail    # pictures of a shot, to try something out
node capture/shoot.mjs ocean skydive …         # whole takes, into out/takes/ (about a second per frame)
node build.mjs                                 # music, mix, cut → out/cropxe-trailer.mp4
node build.mjs --sound                         # only the sound again
```

Two takes can be filmed at the same time with a different `PORT` for each. Set `GAME` to another
checkout of the repository to film that one, so that edits don't change the game between takes. This
trailer was filmed from commit `c6af002`; the shots have not been tried with later versions.

| | |
| --- | --- |
| `edit/timeline.mjs` | The order and length of the shots, in beats. Picture and music both follow it. |
| `capture/shots.js` | What happens in each shot: who is where, what they do, where the camera is. |
| `capture/director.js` | Casting, cameras, motion blur, your hands in the first-person shots. |
| `edit/titles.js` | The words. |
| `edit/compose.js` | Transitions, jolts and colour. |
| `sound/music.mjs`, `sound/mix.mjs` | The music, and how loud everything is. |

## Credits and licences

The end card names the authors of the models, which their licences ask for. Keep it there, or put the
same names in the description wherever the video is posted. The map, "Battle Guy" by
amogusstrikesback2, is **CC BY-NC-SA 4.0**: the video may not be used commercially (paid adverts,
monetised uploads) unless the author agrees or the map is replaced.
