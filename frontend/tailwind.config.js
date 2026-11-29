/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Remap primary clinical scale to Apollo Medical Cyan-Blue (#007C9E / #2582A1)
        teal: {
          50: '#F0F8FA',
          100: '#DCEFF5',
          200: '#B8DFEB',
          300: '#7AC3D9',
          400: '#38A1C2',
          500: '#2582A1',
          600: '#007C9E',
          700: '#006380',
          800: '#004C63',
          900: '#003B4D',
          950: '#002633',
        },
        apollo: {
          blue: '#007C9E',
          jelly: '#2582A1',
          dark: '#005A75',
          navy: '#003B4D',
          deep: '#002633',
          ice: '#F4FAFC',
          soft: '#E6F4F8',
          gold: '#FDB931',
          goldHover: '#F5A60A',
          goldLight: '#FEF6DF',
          charcoal: '#1E2B2E',
        },
        brand: {
          primary: '#007C9E',       // Apollo Medical Cyan-Blue
          primaryHover: '#006380',
          primaryLight: '#DCEFF5',
          secondary: '#FDB931',     // Apollo Mango / Warm Gold CTA
          secondaryHover: '#F5A60A',
          secondaryLight: '#FEF6DF',
          bg: '#F4FAFC',            // Crisp clean clinical ice-white background
          surface: '#FFFFFF',       // Pure white cards
          textPrimary: '#1E2B2E',   // High-contrast charcoal
          textSecondary: '#5A6B70', // Muted clinical grey
          border: '#D5E7ED',        // Subtle cool cyan border
          accent: '#2582A1',
          accentLight: '#E6F4F8',
          emergency: '#DC2626',
          emergencyBg: '#FEF2F2',
          warning: '#F59E0B',
          warningBg: '#FFFBEB',
        },
        hospital: {
          50: '#F0F8FA',
          100: '#DCEFF5',
          200: '#B8DFEB',
          300: '#7AC3D9',
          400: '#38A1C2',
          500: '#2582A1',
          600: '#007C9E',
          700: '#006380',
          800: '#004C63',
          900: '#003B4D',
          950: '#002633',
        },
        azure: {
          DEFAULT: '#007C9E',
          light: '#38A1C2',
          ice: '#E6F4F8',
          hover: '#006380',
        },
        signageRed: {
          DEFAULT: '#dc2626',
          hover: '#b91c1c',
          surface: 'rgba(220, 38, 38, 0.08)',
        },
        emblemGreen: {
          DEFAULT: '#059669',
          light: '#10b981',
          surface: 'rgba(5, 150, 105, 0.08)',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(0, 59, 77, 0.06), 0 1px 2px -1px rgba(0, 59, 77, 0.04)',
        'card-hover': '0 12px 28px -6px rgba(0, 124, 158, 0.14), 0 8px 12px -6px rgba(0, 124, 158, 0.06)',
        elevated: '0 20px 25px -5px rgba(0, 59, 77, 0.1), 0 8px 10px -6px rgba(0, 59, 77, 0.04)',
      },
    },
  },
  plugins: [],
};
