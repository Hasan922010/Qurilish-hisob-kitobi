export function parseErrorPayload(data: unknown, status?: number): string {
  if (typeof data === "string") {
    const trimmed = data.trim().toLowerCase();
    if (trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.startsWith("<")) {
      return status
        ? `Server xatosi (${status}). Backend serverni qayta ishga tushirib ko'ring.`
        : "Serverdan kutilmagan HTML javobi keldi.";
    }
    if (trimmed) return data;
  }
  if (data && typeof data === "object") {
    if ("detail" in data && typeof data.detail === "string") return data.detail;
    const firstVal = Object.values(data)[0];
    if (Array.isArray(firstVal) && typeof firstVal[0] === "string") return firstVal[0];
    if (typeof firstVal === "string") return firstVal;
  }
  return status ? `Server xatosi (${status}). Qayta urinib ko'ring.` : "Xatolik yuz berdi. Qayta urinib ko'ring.";
}
