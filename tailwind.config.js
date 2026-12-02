/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        mithi: {
          ink:   '#475467',
          slate: '#3A4D5C',
          leaf:  '#D9891A',
          cream: '#F4EEE3',
          toast: '#FFAE46',
          green: '#398b6b',
        },
      },
      fontFamily: {
        inter:      ['Inter', 'sans-serif'],
        montserrat: ['Montserrat', 'sans-serif'],
      },
      boxShadow: {
        'card-glow': '0 30px 70px -10px rgba(235,110,40,0.38), 0 15px 35px -10px rgba(0,0,0,0.12)',
      },
    },
  },
  plugins: [],
};
