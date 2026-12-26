import { useEffect, useState } from "react";

export function useDarkMode(): [boolean, (dark: boolean) => void] {
  const [isDark, setIsDark] = useState(() => {
    // Check localStorage first, then system preference
    try {
      const saved = window.localStorage.getItem("vocolex.darkMode");
      if (saved !== null) return saved === "1";
    } catch {
      /* ignore */
    }
    // Fall back to system preference
    if (typeof window !== "undefined") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  });

  const setDarkMode = (dark: boolean) => {
    setIsDark(dark);
    try {
      window.localStorage.setItem("vocolex.darkMode", dark ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (dark) {
      document.documentElement.classList.add("dark-mode");
    } else {
      document.documentElement.classList.remove("dark-mode");
    }
  };

  // Apply theme on mount
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark-mode");
    } else {
      document.documentElement.classList.remove("dark-mode");
    }
  }, [isDark]);

  return [isDark, setDarkMode];
}
