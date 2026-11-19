export function getSingleParam(
    value: string | string[] | undefined
): string | null {
    if (typeof value !== "string" || !value.trim()) {
        return null;
    }

    return value;
}