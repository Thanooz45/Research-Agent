import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";

const THEME_KEY = "verifylens-theme";

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(() => {
    if (typeof window === "undefined") return "system";
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  });

  useEffect(() => {
    localStorage.setItem(THEME_KEY, choice);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = choice === "system" ? (media.matches ? "dark" : "light") : choice;
      document.documentElement.setAttribute("data-theme", resolved);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [choice]);

  return { theme: choice, setTheme: setChoice };
}
