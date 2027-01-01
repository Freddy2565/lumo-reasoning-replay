// Minimal stub for @proton/shared/lib/api/helpers/apiErrorHelper (runtime import in
// core/generation-terminal.ts). Mirrors the shape used there.
export const getApiError = (e: any) => {
    if (!e) return {};
    const { data, status } = e;
    if (!data) return { status };
    const { Error: message, Code: code, Details: details } = data;
    if (!message) return { status };
    return { status, code, message, details };
};
