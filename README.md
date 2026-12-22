# three-leaks

**`scene.remove(mesh)` doesn't free anything.** The geometry, material and textures stay on the GPU until you call `dispose()` on each one. This tells you which ones you forgot, and where they were.

[![Paper lanterns in the dark. The scene uses 44 things, the GPU holds 58, and three-leaks names the 9 textures that were left behind](assets/demo.png)](https://waji200.github.io/three-leaks/)

**[See it leak](https://waji200.github.io/three-leaks/)**, then tick the box and watch it stop.

```sh
npm install --save-dev github:waji200/three-leaks
```

```js
import { watchLeaks } from 'three-leaks'

if (import.meta.env.DEV) watchLeaks(renderer)
```

Use your app as you normally would. When something has been out of the scene for three seconds and is still on the GPU, the console says so:

```
three-leaks: 27 things left the scene but not the GPU, about 13.0 MB
  9 textures last seen in "Shop / Lantern, map", 12.6 MB
  9 geometries last seen in "Shop / Lantern", 458 KB
  9 materials last seen in "Shop / Lantern"
  Call dispose() on them when you remove them.
```

`renderer.info.memory` gives you the total. three-leaks gives you the names, so give your objects a `name`.

## React Three Fiber

Fiber disposes of what it made from your JSX. It leaves alone what you made yourself: `<primitive>`, a texture from `new CanvasTexture()`, a geometry from `useMemo`.

```jsx
function Leaks() {
  const gl = useThree((state) => state.gl)
  useEffect(() => {
    const watch = watchLeaks(gl)
    return () => watch.stop()
  }, [gl])
  return null
}
```

Anything that `useLoader` or `useGLTF` keeps in its cache on purpose will show up too. Leave it out with `ignore`.

## Options

```js
const watch = watchLeaks(renderer, {
  after: 3000,                                  // how long out of the scene before it counts, in ms
  ignore: (resource, kind) => cache.has(resource),
  onLeak: (leak) => {},                         // { kind, name, type, where, bytes, resource }
  log: true,
})

watch.leaks     // what is leaking now, biggest first
watch.report()  // the same as a table in the console
watch.clean()   // dispose of all of it, to see whether that was the problem
watch.stop()    // put the renderer back
```

In a test, use `after: 0`, open and close the thing a few times, draw one more frame and expect `watch.leaks` to be empty.

## What it can't see

- Render targets, and passes from the postprocessing addons, which aren't in a scene.
- Something you keep on purpose to add back later. It is reported after three seconds, and taken off the list when it comes back.
- Sizes are estimates. A driver can use more, and a compressed texture is counted from its data.

It looks through the scenes you draw twice a second, so keep it out of production.

The tests compare it with a renderer that only counts. It was also checked in a browser against `renderer.info.memory` in three.js 0.188: every geometry it named was one that three.js still held, and after `clean()` three.js held none.

MIT © Wajahat Baig
