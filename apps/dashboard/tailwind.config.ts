import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
  	container: {
  		center: true,
  		padding: '1rem',
  		screens: {
  			'2xl': '1400px'
  		}
  	},
  	extend: {
  		colors: {
  			border: 'hsl(var(--border) / 0.07)',
  			'border-md': 'hsl(var(--border) / 0.11)',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			warning: {
  				DEFAULT: 'hsl(var(--warning))',
  				foreground: 'hsl(var(--warning-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))',
  				raised: 'hsl(var(--card-2))'
  			},
  			status: {
  				active: 'hsl(var(--status-active))',
  				'active-glow': 'hsl(var(--status-active-glow))',
  				inactive: 'hsl(var(--status-inactive))',
  				'inactive-glow': 'hsl(var(--status-inactive-glow))',
  				error: 'hsl(var(--status-error))',
  				'error-glow': 'hsl(var(--status-error-glow))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		borderRadius: {
  			xl: 'calc(var(--radius) + 4px)',
  			lg: 'var(--radius)',
  			md: 'var(--radius-sm)',
  			sm: 'calc(var(--radius-sm) - 2px)'
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			},
  			'fade-in': {
  				from: {
  					opacity: '0',
  					transform: 'translateY(10px)'
  				},
  				to: {
  					opacity: '1',
  					transform: 'translateY(0)'
  				}
  			},
  			'vr-pulse': {
  				'0%, 100%': {
  					opacity: '0.5',
  					transform: 'scale(1)'
  				},
  				'50%': {
  					opacity: '0.85',
  					transform: 'scale(1.05)'
  				}
  			},
  			'scan': {
  				'0%': { transform: 'translateX(-100%)' },
  				'100%': { transform: 'translateX(300%)' }
  			},
  			'scan-slow': {
  				'0%': { transform: 'translateX(300%)' },
  				'100%': { transform: 'translateX(-100%)' }
  			},
  			'cube-pulse': {
  				'0%, 100%': { transform: 'scale(1)' },
  				'50%': { transform: 'scale(1.025)' }
  			},
  			'cube-glow': {
  				'0%, 100%': { opacity: '0.7' },
  				'50%': { opacity: '1' }
  			},
  			'float-a': {
  				'0%, 100%': { transform: 'translate3d(0, 0, 0) rotate(-2deg)' },
  				'50%': { transform: 'translate3d(0, -10px, 0) rotate(-2deg)' }
  			},
  			'float-b': {
  				'0%, 100%': { transform: 'translate3d(0, -4px, 0) rotate(1deg)' },
  				'50%': { transform: 'translate3d(0, 8px, 0) rotate(1deg)' }
  			},
  			'float-c': {
  				'0%, 100%': { transform: 'translate3d(0, 0, 0) rotate(2deg)' },
  				'50%': { transform: 'translate3d(0, -12px, 0) rotate(2deg)' }
  			}
  		},
  		animation: {
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out',
  			'fade-in': 'fade-in 0.3s ease-out',
  			'vr-pulse': 'vr-pulse 8s ease-in-out infinite',
  			'scan': 'scan 8s linear infinite',
  			'scan-slow': 'scan-slow 14s linear infinite',
  			'cube-pulse': 'cube-pulse 7s ease-in-out infinite',
  			'cube-glow': 'cube-glow 7s ease-in-out infinite',
  			'float-a': 'float-a 7s ease-in-out infinite',
  			'float-b': 'float-b 9s ease-in-out infinite',
  			'float-c': 'float-c 8s ease-in-out infinite'
  		},
  		fontFamily: {
  		sans: [
  				'Figtree',
  				'ui-sans-serif',
  				'system-ui',
  				'-apple-system',
  				'BlinkMacSystemFont',
  				'Segoe UI',
  				'Roboto',
  				'Helvetica Neue',
  				'Arial',
  				'Noto Sans',
  				'sans-serif'
  			],
  			serif: [
  				'ui-serif',
  				'Georgia',
  				'Cambria',
  				'Times New Roman',
  				'Times',
  				'serif'
  			],
  			mono: [
  				'ui-monospace',
  				'SFMono-Regular',
  				'Menlo',
  				'Monaco',
  				'Consolas',
  				'Liberation Mono',
  				'Courier New',
  				'monospace'
  			]
  		},
  		boxShadow: {
  			'2xs': 'var(--shadow-2xs)',
  			xs: 'var(--shadow-xs)',
  			sm: 'var(--shadow-sm)',
  			md: 'var(--shadow-md)',
  			lg: 'var(--shadow-lg)',
  			xl: 'var(--shadow-xl)',
  			'2xl': 'var(--shadow-2xl)'
  		}
  	}
  },
	plugins: [tailwindcssAnimate],
} satisfies Config;
