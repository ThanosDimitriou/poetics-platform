/**
 * Atmospheric gradient orbs — Poetics Design System §7.
 * Fixed-position blurred radial circles placed at canvas edges.
 * Hidden in print.
 */
export function OrbBackground() {
  return (
    <div className="orb-layer" aria-hidden="true">
      <div className="orb orb-1" />
      <div className="orb orb-2" />
      <div className="orb orb-3" />
      <div className="orb orb-4" />
    </div>
  );
}
