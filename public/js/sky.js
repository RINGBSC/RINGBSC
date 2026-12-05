export function sky(home) {
  const c = document.querySelector("#sky"),
    ctx = c.getContext("2d");
  let w = 0,
    h = 0,
    stars = [],
    id = 0,
    last = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function resize() {
    w = innerWidth;
    h = innerHeight;
    const d = Math.min(devicePixelRatio, 2);
    c.width = w * d;
    c.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    let r = 123481;
    const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
    stars = Array.from(
      { length: Math.floor((w * h) / (home ? 1070 : 2900)) },
      () => ({
        x: rand() * w,
        y: rand() * h,
        r: 0.22 + Math.pow(rand(), 4) * (home ? 2 : 1.1),
        a: 0.14 + rand() * 0.55,
        g: rand() > 0.48,
        p: rand() * 6,
      }),
    );
    draw(0);
  }
  function draw(now) {
    ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.classList.contains("dark");
    for (const s of stars) {
      ctx.fillStyle = s.g
        ? dark
          ? "#e1af55"
          : "#ad761b"
        : dark
          ? "#d7cbd6"
          : "#5e5667";
      ctx.globalAlpha = s.a * (0.78 + 0.22 * Math.cos(now / 5000 + s.p));
      ctx.beginPath();
      ctx.arc(
        s.x,
        s.y + (home ? 2.7 * Math.sin(now / 7500 + s.p) : 0),
        s.r,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function tick(time) {
    if (time - last > 95) {
      draw(time);
      last = time;
    }
    id = requestAnimationFrame(tick);
  }
  resize();
  if (!reduce) id = requestAnimationFrame(tick);
  window.addEventListener("resize", resize);
  window.addEventListener("pagehide", () => cancelAnimationFrame(id));
  document.addEventListener("ring:theme", () => draw(performance.now()));
}
