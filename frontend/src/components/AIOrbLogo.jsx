import React from 'react';

/**
 * Animated AI assistant orb emblem matching the reference liquid-glass choreography:
 * A crisp luminous white sphere framed by a thin medical-teal ring, containing four
 * translucent optical spheres that smoothly breathe from an asymmetric cluster into
 * a concentric bullseye core and bloom back apart.
 */
export function AIOrbLogo({ size = 56, isActive = false, className = '' }) {
  const ringWidth = size >= 48 ? 2 : 1.5;

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        background:
          'radial-gradient(circle at 20% 58%, rgba(196, 241, 255, 0.55) 0%, rgba(255, 255, 255, 1) 50%, rgba(255, 232, 200, 0.55) 100%)',
        border: `${ringWidth}px solid #007C9E`,
        boxShadow: isActive
          ? '0 0 0 3px rgba(253, 185, 49, 0.42), 0 10px 24px -4px rgba(0, 80, 104, 0.45), inset 0 1px 4px rgba(0, 124, 158, 0.14)'
          : '0 8px 20px -4px rgba(0, 51, 68, 0.36), 0 2px 6px rgba(0, 124, 158, 0.16), inset 0 1px 4px rgba(0, 124, 158, 0.10)',
      }}
      aria-hidden="true"
    >
      {/* Inner clipped luminous white cavity */}
      <span
        className="relative w-full h-full rounded-full overflow-hidden block"
        style={{
          background:
            'radial-gradient(circle at 78% 28%, rgba(255, 224, 185, 0.34) 0%, rgba(255, 255, 255, 0.96) 44%, rgba(212, 246, 255, 0.38) 100%)',
          boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.95)',
        }}
      >
        {/* Synchronized breathing cluster (converges to center bullseye -> blooms apart) */}
        <span className={`absolute inset-0 block ${isActive ? 'ai-orb-active' : 'ai-orb-idle'}`}>
          {/* Sphere 1: Large translucent sky-cyan left/mid lobe */}
          <span
            className="ai-orb-sky absolute rounded-full block"
            style={{
              width: '41%',
              height: '41%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle at 36% 32%, rgba(165, 243, 252, 0.92) 0%, rgba(56, 189, 248, 0.86) 52%, rgba(2, 132, 199, 0.78) 100%)',
            }}
          />

          {/* Sphere 2: Medium cerulean-teal upper lobe */}
          <span
            className="ai-orb-cerulean absolute rounded-full block"
            style={{
              width: '31%',
              height: '31%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle at 34% 30%, rgba(103, 232, 249, 0.92) 0%, rgba(8, 145, 178, 0.88) 58%, rgba(0, 90, 117, 0.84) 100%)',
            }}
          />

          {/* Sphere 3: Large deep medical-teal/navy foreground anchor lobe */}
          <span
            className="ai-orb-deep absolute rounded-full block"
            style={{
              width: '42%',
              height: '42%',
              left: '50%',
              top: '50%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(circle at 32% 30%, rgba(29, 137, 168, 0.92) 0%, rgba(0, 90, 117, 0.92) 56%, rgba(0, 51, 68, 0.95) 100%)',
              boxShadow: '0 2px 6px rgba(0, 51, 68, 0.18)',
            }}
          />

          {/* Sphere 4: Warm glowing amber/orange core dot */}
          <span
            className="ai-orb-core absolute rounded-full block z-10"
            style={{
              width: '17%',
              height: '17%',
              left: '50%',
              top: '50%',
              background:
                'radial-gradient(circle at 36% 32%, #FFE082 0%, #FB923C 58%, #EA580C 100%)',
              boxShadow:
                '0 0 8px rgba(251, 146, 60, 0.72), 0 0 14px rgba(253, 185, 49, 0.42)',
            }}
          />
        </span>

        {/* Delicate glossy glass highlight */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none block z-20"
          style={{
            background:
              'linear-gradient(145deg, rgba(255, 255, 255, 0.48) 0%, rgba(255, 255, 255, 0) 44%)',
          }}
        />
      </span>
    </span>
  );
}

export default AIOrbLogo;
