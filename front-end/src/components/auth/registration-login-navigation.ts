export const REGISTRATION_LOGIN_PATH = "/login";
export const REGISTRATION_STAGE_COUNT = 3;

export function getRegistrationLoginNavigation(): { path: string; internal: true } {
  return { path: REGISTRATION_LOGIN_PATH, internal: true };
}

export function registrationExitPreservesFormState(action: "cancel" | "confirm"): boolean {
  return action === "cancel";
}

export function registrationUrlContainsSensitiveData(url: string): boolean {
  return /(?:password|confirmPassword|token|dui|email)=/i.test(url);
}
