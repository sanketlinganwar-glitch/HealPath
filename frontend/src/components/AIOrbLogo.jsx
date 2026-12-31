import React from 'react';

/**
 * Animated AI assistant orb emblem matched to the reference liquid-glass choreography:
 * A pure luminous white sphere with a delicate translucent aqua glass rim (zero dark
 * fringe on dark headers), housing four symmetrically feathered optical spheres orbiting
 * smoothly in a continuous 6.2s elliptical cycle.
 */
export function AIOrbLogo({ size = 56, isActive = false, className = '' }) {
  const ringWidth = size >= 48 ? 1.5 : 1.2;

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: '#FFFFFF',
        backgroundClip: 'padding-box',
        border: `${ringWidth}px solid rgba(118, 206, 222, 0.78)`,
        boxShadow: isActive
          ? '0 0 0 2.5px rgba(244, 143, 89, 0.34), 0 8px 22px -4px rgba(4, 92, 118, 0.42)'
          : '0 6px 18px -4px rgba(4, 62, 82, 0.32), 0 1px 4px rgba(49, 154, 183, 0.14)',
      }}
      aria-hidden="true"
    >
      {/* Inner clipped luminous white glass cavity (isolated so multiply never bleeds onto dark headers) */}
      <span
        className="relative w-full h-full rounded-full overflow-hidden block"
        style={{
          isolation: 'isolate',
          background:
            'radial-gradient(circle at 76% 32%, rgba(255, 244, 220, 0.62) 0%, rgba(255, 255, 255, 0.99) 46%, rgba(235, 248, 254, 0.78) 86%, rgba(196, 232, 242, 0.50) 100%)',
          boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.94), inset 0 1px 5px rgba(63, 181, 210, 0.10)',
        }}
      >
        {/* Synchronized continuous 6.2s liquid orbit cluster */}
        <span className={`absolute inset-0 block ${isActive ? 'ai-orb-active' : 'ai-orb-idle'}`}>
          {/* Soft warm peach ambient halo tracking behind the orange ember */}
          <span
            className="ai-orb-aura absolute rounded-full pointer-events-none block"
            style={{
              width: '46%',
              height: '46%',
              left: '50%',
              top: '50%',
              background:
                'radial-gradient(circle closest-side at 50% 50%, rgba(255, 198, 138, 0.44) 0%, rgba(255, 226, 188, 0.18) 52%, rgba(255, 245, 230, 0) 100%)',
            }}
          />

          {/* Sphere 1: Large luminous sky-cyan optical lobe (symmetric 360° feather) */}
          <span
            className="ai-orb-sky absolute rounded-full block"
            style={{
              width: '46%',
              height: '46%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle closest-side at 50% 50%, rgba(108, 220, 242, 0.84) 0%, rgba(62, 186, 218, 0.78) 58%, rgba(44, 168, 204, 0.62) 82%, rgba(44, 168, 204, 0) 100%)',
            }}
          />

          {/* Sphere 2: Medium cerulean-teal upper lobe (symmetric 360° feather) */}
          <span
            className="ai-orb-cerulean absolute rounded-full block"
            style={{
              width: '31%',
              height: '31%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle closest-side at 50% 50%, rgba(92, 206, 228, 0.82) 0%, rgba(48, 162, 192, 0.78) 58%, rgba(26, 134, 164, 0.62) 82%, rgba(26, 134, 164, 0) 100%)',
            }}
          />

          {/* Sphere 3: Large luminous marine-teal anchor lobe (symmetric 360° feather) */}
          <span
            className="ai-orb-deep absolute rounded-full block"
            style={{
              width: '44%',
              height: '44%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle closest-side at 50% 50%, rgba(42, 162, 190, 0.88) 0%, rgba(16, 128, 158, 0.86) 60%, rgba(6, 108, 136, 0.72) 84%, rgba(6, 108, 136, 0) 100%)',
            }}
          />

          {/* Sphere 4: Delicate warm glowing peach-orange ember core */}
          <span
            className="ai-orb-core absolute rounded-full block z-10"
            style={{
              width: '19%',
              height: '19%',
              left: '50%',
              top: '50%',
              background:
                'radial-gradient(circle closest-side at 50% 50%, rgba(255, 224, 146, 0.98) 0%, rgba(252, 158, 76, 0.94) 44%, rgba(244, 126, 56, 0.66) 72%, rgba(248, 168, 106, 0) 100%)',
            }}
          />
        </span>

        {/* Soft specular sheen */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none block z-20"
          style={{
            background:
              'radial-gradient(circle at 32% 24%, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0) 48%)',
          }}
        />
      </span>
    </span>
  );
}

export default AIOrbLogo;
