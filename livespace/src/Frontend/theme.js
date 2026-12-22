import { useCallback, useState } from "react";

const KEY = "ls_theme";

// The starting theme is set by a small script in public/index.html, before first paint.
export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "light");

  const toggleTheme = useCallback(() => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // storage blocked: the choice lasts until reload
    }
    setTheme(next);
  }, []);

  return { theme, toggleTheme };
}
