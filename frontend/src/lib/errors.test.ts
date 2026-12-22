import { describe, expect, it } from "vitest";
import { ApiError, formatErrorMessage, getFieldErrors } from "./api";
import { translateHttpError, formatEmailErrorReason, summarizeEmailError } from "./errors";

describe("Centralized error translation (Group G)", () => {
  it("translates network, 401, 403, 404, 409, 422, 503, and 500 responses consistently", () => {
    const net = translateHttpError(0, null);
    expect(net.code).toBe("network_error");
    expect(net.message).toBe("Can't reach the server. Check your connection and try again.");

    const unauth = translateHttpError(401, { message: "Not authenticated" });
    expect(unauth.message).toBe("Your session expired. Please sign in again.");

    const forbidden = translateHttpError(403, { message: "Forbidden" }, "manage users");
    expect(forbidden.message).toBe(
      "You don't have permission to manage users. Ask the Intern Head if you need access."
    );

    const notFound = translateHttpError(404, { code: "not_found", message: "Intern 42 not found." });
    expect(notFound.message).toBe("Intern 42 not found.");

    const exited = translateHttpError(409, {
      code: "intern_exited",
      message: "This intern has exited the programme, so their records can no longer be changed.",
    });
    expect(exited.code).toBe("intern_exited");
    expect(exited.message).toContain("exited the programme");

    const invalid = translateHttpError(422, {
      code: "validation_error",
      field_errors: { email: "value is not a valid email address" },
    });
    expect(invalid.fieldErrors.email).toBe("value is not a valid email address");

    const unconfigured = translateHttpError(503, {
      code: "integration_not_configured",
      message: "Gmail integration requires credentials.",
    });
    expect(unconfigured.message).toBe("Gmail integration requires credentials.");

    const externalErr = translateHttpError(502, {
      code: "external_service_error",
      message: "Failed to refresh Gmail OAuth token: 401 unauthorized_client",
      hint: "Verify credentials and retry the external request.",
    });
    expect(externalErr.message).toContain("Failed to refresh Gmail OAuth token");
    expect(externalErr.hint).toContain("Verify credentials");

    const serverErr = translateHttpError(500, { request_id: "abc12345" });
    expect(serverErr.message).toContain("Something went wrong on our side");
    expect(serverErr.message).toContain("abc12345");
  });

  it("extracts typed ApiError message and field errors cleanly", () => {
    const err = new ApiError(422, "Validation failed", {
      code: "validation_error",
      fieldErrors: { name: "String should have at least 2 characters" },
      requestId: "req-1",
    });
    expect(formatErrorMessage(err)).toBe("Validation failed");
    expect(getFieldErrors(err)).toEqual({ name: "String should have at least 2 characters" });
    expect(formatErrorMessage(new TypeError("Failed to fetch"))).toBe(
      "Can't reach the server. Check your connection and try again."
    );
  });

  it("condenses repeated Gmail OAuth JSON errors into clear concise messages", () => {
    const noisy =
      'aarav.sharma@example.com: Failed to refresh Gmail OAuth token: 400 { "error": "invalid_grant", "error_description": "Token has been expired or revoked." }; aditya.kulkarni@example.com: Failed to refresh Gmail OAuth token: 400 { "error": "invalid_grant", "error_description": "Token has been expired or revoked." }';
    const summary = summarizeEmailError(noisy);
    expect(summary).toContain("Gmail OAuth token expired or revoked");
    expect(summary).not.toContain("aarav.sharma@example.com");
    expect(summary).not.toContain("aditya.kulkarni@example.com");
    expect(formatEmailErrorReason("[Errno 11001] getaddrinfo failed")).toContain(
      "[Errno 11001] getaddrinfo failed"
    );
  });
});
