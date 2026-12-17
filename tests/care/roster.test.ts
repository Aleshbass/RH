import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "../../lib/care/csv";
import { checkRosterRow, guessColumns, normaliseDate, prepareProviders, prepareRoster } from "../../lib/care/roster";

describe("CSV", () => {
  it("reads quotes, commas and line breaks inside quotes, CRLF and a BOM", () => {
    const text = '﻿id,name,note\r\n"A1","Okoro, Ada","said ""hi""\nthen left"\r\nB2,Bola,\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["id", "name", "note"],
      ["A1", "Okoro, Ada", 'said "hi"\nthen left'],
      ["B2", "Bola", ""],
    ]);
  });

  it("writes CSV that reads back the same, and defuses spreadsheet formulas", () => {
    const csv = toCsv(["a", "b"], [["x,y", '=HYPERLINK("bad")'], ["plain", null]]);
    expect(parseCsv(csv)).toEqual([["a", "b"], ["x,y", `'=HYPERLINK("bad")`], ["plain", ""]]);
  });
});

describe("roster", () => {
  it("guesses common column names", () => {
    expect(guessColumns(["Enrollee ID", "Full Name", "Phone Number", "Plan", "DOB"])).toEqual({ enroleeRef: 0, name: 1, phone: 2, planName: 3, dob: 4 });
  });

  it("reads Nigerian day-first dates and ISO dates, and rejects impossible ones", () => {
    expect(normaliseDate("31/01/1990")).toBe("1990-01-31");
    expect(normaliseDate("1-2-2001")).toBe("2001-02-01");
    expect(normaliseDate("2027-12-31")).toBe("2027-12-31");
    expect(normaliseDate("31/02/2020")).toBeNull();
    expect(normaliseDate("yesterday")).toBeNull();
  });

  it("normalises a row and keeps optional fields optional", () => {
    expect(checkRosterRow({ enroleeRef: " HMO/123 ", phone: "0803 123 4567" })).toEqual({ row: { enroleeRef: "HMO/123", phoneE164: "+2348031234567" } });
    expect(checkRosterRow({ enroleeRef: "A1", phone: "12" })).toEqual({ problem: "Phone isn't a Nigerian number" });
    expect(checkRosterRow({ enroleeRef: "", phone: "08031234567" })).toEqual({ problem: "Member ID is missing" });
    expect(checkRosterRow({ enroleeRef: "A1", phone: "08031234567", dob: "13/13/1990" })).toMatchObject({ problem: expect.stringContaining("Date of birth") });
  });

  it("reports bad rows with spreadsheet line numbers and keeps the last duplicate", () => {
    const rows = parseCsv("member id,phone\nA1,08031234567\nA2,bad\nA1,08099999999\n");
    const res = prepareRoster(rows, guessColumns(rows[0]));
    expect(res.valid).toEqual([{ enroleeRef: "A1", phoneE164: "+2348099999999" }]);
    expect(res.problems).toEqual([
      { line: 3, enroleeRef: "A2", problem: "Phone isn't a Nigerian number" },
      { line: 2, enroleeRef: "A1", problem: "Duplicate member ID; line 4 was used instead" },
    ]);
  });
});

describe("providers", () => {
  it("reads the template columns, states and services", () => {
    const rows = parseCsv("name,type,state,address,phone,services\nEko Hospital,Hospital,lagos state,1 Rd,08031234567,physio;emergency\n,Clinic,Lagos,,,\nX,Clinic,Accra,,,\n");
    const res = prepareProviders(rows);
    expect(res.valid).toEqual([
      { name: "Eko Hospital", type: "Hospital", state: "Lagos", address: "1 Rd", phoneE164: "+2348031234567", services: ["physio", "emergency"] },
    ]);
    expect(res.problems.map((p) => p.problem)).toEqual(["Name is missing", "State isn't a Nigerian state"]);
  });
});
