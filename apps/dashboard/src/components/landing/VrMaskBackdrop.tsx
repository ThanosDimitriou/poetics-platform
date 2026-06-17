import { useEffect, useState } from "react";

/**
 * Hero backdrop — gives the feeling of standing inside a dot-grid cube/room.
 *
 * Six tilted dot-grid planes (floor, ceiling, left, right, back wall, front wall)
 * converge at vanishing points to suggest a 3D space. The whole rig pulses
 * subtly as one unit, with a slow scroll parallax for depth.
 *
 * Pure CSS — no mouse interaction.
 */
export function VrMaskBackdrop() {
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setScrollY(window.scrollY));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const drift = -scrollY * 0.18;

  // Shared dot-grid background style
  const dotGrid = (alpha: number) => ({
    backgroundImage: `radial-gradient(hsl(var(--primary) / ${alpha}) 1.2px, transparent 1.6px)`,
    backgroundSize: "44px 44px",
  });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ perspective: "1100px", perspectiveOrigin: "50% 50%" }}
    >
      {/* The cube rig — pulses as one */}
      <div
        className="absolute inset-0 animate-cube-pulse will-change-transform"
        style={{
          transformStyle: "preserve-3d",
          transform: `translate3d(0, ${drift}px, 0)`,
        }}
      >
        {/* Floor */}
        <div
          className="absolute inset-x-0 bottom-0 h-[120%] origin-bottom"
          style={{
            ...dotGrid(0.55),
            transform: "rotateX(65deg)",
            maskImage:
              "linear-gradient(to top, black 5%, black 40%, transparent 95%)",
            WebkitMaskImage:
              "linear-gradient(to top, black 5%, black 40%, transparent 95%)",
            opacity: 0.55,
          }}
        />
        {/* Ceiling */}
        <div
          className="absolute inset-x-0 top-0 h-[120%] origin-top"
          style={{
            ...dotGrid(0.45),
            transform: "rotateX(-65deg)",
            maskImage:
              "linear-gradient(to bottom, black 5%, black 40%, transparent 95%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, black 5%, black 40%, transparent 95%)",
            opacity: 0.4,
          }}
        />
        {/* Left wall */}
        <div
          className="absolute inset-y-0 left-0 w-[60%] origin-left"
          style={{
            ...dotGrid(0.4),
            transform: "rotateY(60deg)",
            maskImage:
              "linear-gradient(to right, black 5%, black 35%, transparent 90%)",
            WebkitMaskImage:
              "linear-gradient(to right, black 5%, black 35%, transparent 90%)",
            opacity: 0.45,
          }}
        />
        {/* Right wall */}
        <div
          className="absolute inset-y-0 right-0 w-[60%] origin-right"
          style={{
            ...dotGrid(0.4),
            transform: "rotateY(-60deg)",
            maskImage:
              "linear-gradient(to left, black 5%, black 35%, transparent 90%)",
            WebkitMaskImage:
              "linear-gradient(to left, black 5%, black 35%, transparent 90%)",
            opacity: 0.45,
          }}
        />
        {/* Back wall — flat, far away, fading toward the centre */}
        <div
          className="absolute inset-0"
          style={{
            ...dotGrid(0.35),
            transform: "translateZ(-300px)",
            maskImage:
              "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent 80%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent 80%)",
            opacity: 0.4,
          }}
        />
      </div>

      {/* Soft cobalt glow inside the cube — gives volumetric depth */}
      <div
        className="absolute inset-0 animate-cube-glow"
        style={{
          background:
            "radial-gradient(ellipse 60% 50% at 50% 45%, hsl(var(--primary) / 0.18), transparent 70%)",
        }}
      />

      {/* Edge vignette to seal the "room" */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 80% 70% at 50% 50%, transparent 55%, hsl(var(--background)) 100%)",
        }}
      />

      {/* HUD scan-lines */}
      <div className="absolute inset-x-0 top-1/3 h-px overflow-hidden">
        <div
          className="absolute h-px w-1/2 animate-scan"
          style={{
            background:
              "linear-gradient(90deg, transparent, hsl(var(--primary) / 0.5), transparent)",
          }}
        />
      </div>
      <div className="absolute inset-x-0 top-2/3 h-px overflow-hidden">
        <div
          className="absolute h-px w-1/3 animate-scan-slow"
          style={{
            background:
              "linear-gradient(90deg, transparent, hsl(var(--primary) / 0.35), transparent)",
          }}
        />
      </div>
    </div>
  );
}
