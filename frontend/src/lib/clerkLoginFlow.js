/**
 * Orchestrates Clerk sign-in, legacy bcrypt migration fallback,
 * and Clerk Client Trust / Second Factor email_code verification
 * using @clerk/react/legacy SignInResource APIs.
 */

const EXPIRED_SIGN_IN_CODES = new Set([
  "resource_not_found",
  "sign_in_expired",
  "client_state_invalid",
]);

export function isExpiredSignInError(err) {
  const code = err?.errors?.[0]?.code;
  if (code && EXPIRED_SIGN_IN_CODES.has(code)) {
    return true;
  }
  const status = err?.status;
  return status === 404 || status === 410;
}

export async function handleSignInOutcome({
  result,
  signIn,
  setActive,
  fallbackEmail = "",
}) {
  if (!result) {
    return { status: "error", message: "Sign in failed. Please try again." };
  }

  if (result.status === "complete") {
    if (!result.createdSessionId) {
      return {
        status: "error",
        message: "Sign in completed without an active session. Please try again.",
      };
    }
    await setActive({ session: result.createdSessionId });
    return { status: "complete" };
  }

  if (
    result.status === "needs_client_trust" ||
    result.status === "needs_second_factor"
  ) {
    const factors =
      result.supportedSecondFactors || signIn.supportedSecondFactors || [];
    const emailCodeFactor = factors.find((f) => f.strategy === "email_code");

    if (!emailCodeFactor) {
      return {
        status: "unsupported_second_factor",
        message:
          "Additional verification is required, but email code verification is not available for this account.",
      };
    }

    await signIn.prepareSecondFactor({
      strategy: "email_code",
      ...(emailCodeFactor.emailAddressId
        ? { emailAddressId: emailCodeFactor.emailAddressId }
        : {}),
    });

    return {
      status: "needs_email_verification",
      emailAddressId: emailCodeFactor.emailAddressId || null,
      safeIdentifier: emailCodeFactor.safeIdentifier || fallbackEmail,
    };
  }

  return {
    status: "incomplete",
    message: `Sign in status: ${result.status}`,
  };
}

export async function submitClientTrustCode({
  code,
  signIn,
  setActive,
}) {
  const trimmedCode = typeof code === "string" ? code.trim() : "";
  if (!trimmedCode) {
    return { status: "validation_error", message: "Please enter the verification code" };
  }

  const verifyResult = await signIn.attemptSecondFactor({
    strategy: "email_code",
    code: trimmedCode,
  });

  if (verifyResult.status === "complete") {
    if (!verifyResult.createdSessionId) {
      return {
        status: "error",
        message: "Verification completed without an active session. Please sign in again.",
      };
    }
    await setActive({ session: verifyResult.createdSessionId });
    return { status: "complete" };
  }

  return {
    status: "incomplete",
    message: `Verification status: ${verifyResult.status}`,
  };
}

export const LEGACY_NOT_MIGRATED_RESET_MESSAGE =
  "We couldn't reset a password for this email. Check the spelling. If you signed up with Google, use Continue with Google. If you have an older account, sign in once with your old password.";

const LEGACY_MIGRATION_ERROR_CODES = new Set([
  "form_identifier_not_found",
  "strategy_for_user_invalid",
]);

export function isLegacyNotMigratedError(err) {
  const code = err?.errors?.[0]?.code;
  return Boolean(code && LEGACY_MIGRATION_ERROR_CODES.has(code));
}

export async function requestPasswordResetCode({ email, signIn }) {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail) {
    return { status: "validation_error", message: "Enter your email address" };
  }

  try {
    await signIn.create({
      strategy: "reset_password_email_code",
      identifier: normalizedEmail,
    });
    return { status: "code_sent", email: normalizedEmail };
  } catch (err) {
    if (isLegacyNotMigratedError(err)) {
      return {
        status: "legacy_account",
        message: LEGACY_NOT_MIGRATED_RESET_MESSAGE,
      };
    }
    throw err;
  }
}

export async function resendPasswordResetCode({ signIn }) {
  await signIn.prepareFirstFactor({
    strategy: "reset_password_email_code",
  });
}

export async function completePasswordReset({
  code,
  password,
  signIn,
  setActive,
  fallbackEmail = "",
}) {
  const trimmedCode = typeof code === "string" ? code.trim() : "";
  if (!trimmedCode) {
    return {
      status: "validation_error",
      field: "code",
      message: "Enter the reset code from your email",
    };
  }
  if (typeof password !== "string" || !password) {
    return {
      status: "validation_error",
      field: "password",
      message: "Enter a new password",
    };
  }

  const result = await signIn.attemptFirstFactor({
    strategy: "reset_password_email_code",
    code: trimmedCode,
    password,
  });

  if (result?.status === "complete") {
    if (!result.createdSessionId) {
      return {
        status: "error",
        message: "Password reset completed without an active session. Please sign in.",
      };
    }
    await setActive({ session: result.createdSessionId });
    return { status: "complete" };
  }

  if (
    result?.status === "needs_second_factor" ||
    result?.status === "needs_client_trust"
  ) {
    return handleSignInOutcome({ result, signIn, setActive, fallbackEmail });
  }

  return {
    status: "incomplete",
    message: result?.status
      ? `Password reset status: ${result.status}`
      : "Unable to complete password reset. Please try again.",
  };
}

export async function resendClientTrustCode({
  signIn,
  emailAddressId,
}) {
  await signIn.prepareSecondFactor({
    strategy: "email_code",
    ...(emailAddressId ? { emailAddressId } : {}),
  });
}
