import React from 'react';

/**
 * Animated Apollo-inspired AI assistant orb emblem.
 * Renders four translucent glowing orbs drifting inside a sleek medical-blue glass ring.
 */
export function AIOrbLogo({ size = 56, isActive = false, className = '' }) {
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        padding: Math.max(2, Math.round(size * 0.045)),
        background: 'linear-gradient(135deg, #007C9E 0%, #38A1C2 50%, #005A75 100%)',
        boxShadow: isActive
          ? '0 0 0 3px rgba(253, 185, 49, 0.45), 0 10px 26px -4px rgba(0, 124, 158, 0.5)'
          : '0 8px 22px -4px rgba(0, 59, 77, 0.42), 0 2px 6px rgba(0, 124, 158, 0.2)',
      }}
      aria-hidden="true"
    >
      {/* Inner frosted white-cyan glass sphere */}
      <span
        className="relative w-full h-full rounded-full overflow-hidden block border border-white/90"
        style={{
          background:
            'radial-gradient(circle at 22% 45%, rgba(207, 244, 255, 0.95) 0%, rgba(255, 255, 255, 0.98) 56%, rgba(255, 232, 204, 0.9) 100%)',
          boxShadow: 'inset 0 2px 6px rgba(0, 124, 158, 0.16), inset 0 -2px 5px rgba(251, 146, 60, 0.12)',
        }}
      >
        {/* Slow rotating orbital container */}
        <span className={`absolute inset-0 block ${isActive ? 'ai-orb-spin-active' : 'ai-orb-spin'}`}>
          {/* Soft back cyan orb */}
          <span
            className="ai-orb-3 absolute rounded-full block"
            style={{
              width: '44%',
              height: '44%',
              left: '16%',
              top: '34%',
              opacity: 0.78,
              background: 'radial-gradient(circle at 35% 30%, #A5F3FC 0%, #22D3EE 55%, #0284C7 100%)',
              filter: 'blur(0.3px)',
            }}
          />

          {/* Top mid translucent turquoise orb */}
          <span
            className="ai-orb-1 absolute rounded-full block"
            style={{
              width: '42%',
              height: '42%',
              left: '22%',
              top: '16%',
              opacity: 0.88,
              background: 'radial-gradient(circle at 35% 28%, #67E8F9 0%, #0891B2 60%, #005A75 100%)',
              boxShadow: '0 2px 6px rgba(8, 145, 178, 0.25)',
            }}
          />

          {/* Large foreground deep medical-teal orb */}
          <span
            className="ai-orb-2 absolute rounded-full block"
            style={{
              width: '48%',
              height: '48%',
              left: '34%',
              top: '36%',
              opacity: 0.94,
              background: 'radial-gradient(circle at 32% 30%, #2582A1 0%, #005A75 58%, #003344 100%)',
              boxShadow: '0 3px 8px rgba(0, 59, 77, 0.28)',
            }}
          />

          {/* Warm gold/orange glowing accent sphere */}
          <span
            className="ai-orb-4 absolute rounded-full block"
            style={{
              width: '19%',
              height: '19%',
              right: '16%',
              top: '32%',
              opacity: 0.95,
              background: 'radial-gradient(circle at 35% 30%, #FDE047 0%, #FB923C 58%, #EA580C 100%)',
              boxShadow: '0 0 8px rgba(251, 146, 60, 0.55)',
            }}
          />
        </span>

        {/* Subtle glossy specular highlight on glass surface */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none block"
          style={{
            background:
              'linear-gradient(145deg, rgba(255, 255, 255, 0.52) 0%, rgba(255, 255, 255, 0) 48%)',
          }}
        />
      </span>
    </span>
  );
}

export default AIOrbLogo;
