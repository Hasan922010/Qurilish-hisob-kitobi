/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        excel: {
          green: "#107C41",
          greenDark: "#0B5C2F",
          border: "#D1D5DB",
          header: "#F3F4F6",
          zebra: "#F9FAFB",
          debt: "#B91C1C",
          paid: "#15803D",
        },
      },
    },
  },
  plugins: [],
};
