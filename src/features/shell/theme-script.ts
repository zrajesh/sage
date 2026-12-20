/**
 * Theme before first paint: the stored choice is set on the document by a tiny inline script in
 * the root layout, so no page (signed in, sign-in, onboarding or error) flashes the system theme.
 */
export const THEME_KEY = "sage-theme";

/** Runs before the body renders; storage may be blocked, then the system theme stays. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
