import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookingApp } from "../app/booking-app";
import { CalendarMonth, type VehicleBooking } from "../app/calendar-month";
import VehicleUsagePage from "../app/vehicle-usage/page";
import type { EarlyReturnRequest } from "../lib/early-returns/types";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });
const id = "00000000-0000-4000-8000-000000000001";

function returnFixture(index: number, status: EarlyReturnRequest["status"]): EarlyReturnRequest {
  const requestedAt = new Date(Date.UTC(2026, 10, 13, 6, 30 - index)).toISOString();
  const decisionAt = new Date(Date.UTC(2026, 10, 13, 7, index)).toISOString();
  const returnId = `early-return-${index}`;
  return {
    id: returnId, booking_id: returnId, status, requested_at: requestedAt, created_at: requestedAt, updated_at: decisionAt,
    confirmed_at: status === "confirmed" ? decisionAt : null, rejected_at: status === "rejected" ? decisionAt : null,
    reviewed_by: status === "pending" ? null : "หัวหน้า",
    booking: {
      id: returnId, purpose: `ภารกิจ ${index}`, name: "ผู้ทดสอบ", location: "สำนักงาน", status: "confirmed",
      startAt: "2026-11-13T00:00:00Z", endAt: "2026-11-13T10:00:00Z", updatedAt: decisionAt,
    },
  };
}

describe("approver dashboard", () => {
  it.each([0, 1, 5, 6, 26])("shows a collapsed history and can reach all %i reviewed returns", async count => {
    const returns = Array.from({ length: count }, (_, index) => returnFixture(index, index % 2 ? "rejected" : "confirmed"));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ requests: url === "/api/early-returns" ? [returnFixture(30, "pending"), ...returns] : [] }),
    })));
    const view = render(<VehicleUsagePage />);
    const history = screen.getByRole("region", { name: "ประวัติแจ้งคืนรถก่อนกำหนด" });
    await within(history).findByText(`${count} รายการ`);
    const toggle = within(history).getByRole("button", { name: /ประวัติแจ้งคืนรถก่อนกำหนด/ });
    const ids = () => within(history).queryAllByRole("article").map(card => card.id);
    const expected = returns.toReversed().map(request => `return-${request.id}`);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(ids()).toEqual([]);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(ids()).toEqual(expected.slice(0, 5));
    if (count === 0) expect(within(history).getByText("ยังไม่มีประวัติแจ้งคืนรถก่อนกำหนด")).toBeTruthy();
    if (count >= 5) {
      expect(within(history).getAllByText("ยืนยันคืนรถแล้ว").length).toBeGreaterThan(0);
      expect(within(history).getAllByText("ไม่ยืนยันคืนรถ").length).toBeGreaterThan(0);
    }
    if (count > 5) {
      fireEvent.click(within(history).getByRole("button", { name: "ดูประวัติทั้งหมด" }));
      expect(document.activeElement?.id).toBe(expected[5]);
      expect(ids()).toEqual(expected.slice(0, 20));
      if (count > 20) fireEvent.click(within(history).getByRole("button", { name: "โหลดเพิ่ม" }));
    }
    expect(ids()).toEqual(expected);
    expect(within(history).queryByRole("button", { name: /ดูประวัติทั้งหมด|โหลดเพิ่ม/ })).toBeNull();
    fireEvent.click(toggle);
    expect(ids()).toEqual([]);
    fireEvent.click(toggle);
    expect(ids()).toEqual(expected.slice(0, 5));
    view.unmount();
    render(<VehicleUsagePage />);
    expect(screen.getByRole("button", { name: /ดูประวัติย้อนหลัง/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("places both actionable queues and their counts above both history sections", async () => {
    const request = {
      id, status: "pending", purpose: "ขอรถไปประชุม", name: "ผู้ทดสอบ", vehicleName: "รถยนต์ส่วนกลาง", destination: "สำนักงาน",
      createdAt: "2026-11-12T00:00:00Z", startAt: "2026-11-13T00:00:00Z", endAt: "2026-11-13T10:00:00Z",
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ requests: url === "/api/early-returns" ? [returnFixture(30, "pending")] : url.endsWith("?status=history") ? [] : [request] }),
    })));
    render(<VehicleUsagePage />);
    const approvals = screen.getByRole("region", { name: "คำขอรออนุมัติ" });
    const pendingReturns = screen.getByRole("region", { name: "รอยืนยันคืนรถก่อนกำหนด" });
    await within(approvals).findByRole("button", { name: "อนุมัติ" });
    await within(pendingReturns).findByRole("button", { name: "ยืนยันคืนรถ" });
    expect(within(approvals).getByText("1 รายการ")).toBeTruthy();
    expect(within(pendingReturns).getByText("1 รายการ")).toBeTruthy();
    expect(screen.getAllByRole("region")).toEqual([
      approvals, pendingReturns, screen.getByRole("region", { name: "ประวัติแจ้งคืนรถก่อนกำหนด" }),
      screen.getByRole("region", { name: "รายการที่ดำเนินการแล้ว" }),
    ]);
  });
});
describe("early return integrated UI", () => {
  it("keeps the active Home action above booking when browsing a different calendar month", async () => {
    const now = Date.now();
    const active = { id, startAt: new Date(now - 3600000).toISOString(), endAt: new Date(now + 3600000).toISOString(), name: "ผู้ทดสอบ", purpose: "ประชุม", status: "confirmed" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => url === "/api/bookings/current" ? { bookings: [active] } : url.startsWith("/api/bookings?") ? { bookings: [] } : { requests: [], serverTime: new Date().toISOString() } })));
    render(<BookingApp />);
    const action = await screen.findByRole("button", { name: /แจ้งคืนรถก่อนกำหนด/ });
    const book = screen.getAllByRole("button", { name: "＋ จองรถ" })[0];
    expect(action.parentElement).toBe(book.parentElement);
    expect(action.compareDocumentPosition(book) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /แจ้งคืนรถก่อนกำหนด/ })).toBeTruthy());
  });
  it("marks later days free while preserving the planned calendar event and actual return annotation", () => {
    const entry: VehicleBooking = { id, startAt: "2026-11-13T00:00:00Z", endAt: "2026-11-15T10:00:00Z", actualReturnAt: "2026-11-13T06:20:00Z", name: "ผู้ทดสอบ", purpose: "ประชุม", location: "สำนักงาน", status: "confirmed", updatedAt: "2026-11-13T06:35:00Z" };
    render(<CalendarMonth bookings={[entry]} initialMonth={new Date(2026, 10, 13)} today={new Date("2026-11-13T07:00:00Z")} loading={false} error="" onRetry={() => {}} onRangeChange={() => {}} onBook={() => {}} onEvent={() => {}} />);
    expect(screen.getByRole("gridcell", { name: "2026-11-14 ว่างทั้งวัน, 1 รายการ" })).toBeTruthy();
    expect(screen.getByRole("gridcell", { name: "2026-11-13 ยังมีเวลาว่าง, 1 รายการ" })).toBeTruthy();
    expect(screen.getAllByText(/คืนก่อนกำหนด 13:20/).length).toBeGreaterThan(0);
    expect(screen.getAllByTitle(/07:00–17:00.*คืนก่อนกำหนด 13:20/).length).toBeGreaterThan(0);
  });
  it.each([["ยืนยันคืนรถ", "confirm"], ["ไม่ยืนยัน", "reject"]])("opens the existing manager PIN dialog for %s from the LINE deep link", async (label, action) => {
    window.history.replaceState({}, "", `/?returnRequest=${id}`);
    const pending = { id, booking_id: id, status: "pending", requested_at: "2026-11-13T06:20:00Z", booking: { name: "ผู้ทดสอบ", purpose: "ประชุม", startAt: "2026-11-13T00:00:00Z", endAt: "2026-11-13T10:00:00Z" } };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => ({ ok: true, json: async () => init?.method === "POST" ? { request: { ...pending, status: "confirmed" } } : url === "/api/early-returns" ? { requests: [pending] } : { requests: [] } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VehicleUsagePage />);
    fireEvent.click(await screen.findByRole("button", { name: label }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Manager PIN"), { target: { value: "654321" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/early-returns/${id}/${action}`, expect.objectContaining({ method: "POST", body: JSON.stringify({ pin: "654321" }) })));
    expect(document.getElementById(`return-${id}`)?.className).toContain("returnHighlighted");
  });
});
