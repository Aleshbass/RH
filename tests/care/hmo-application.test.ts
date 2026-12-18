import { describe, expect, it } from "vitest";
import {
  NIGERIAN_STATES,
  applicationSubmissionSchema,
  contactStepSchema,
  fileProblem,
  mimeMatchesExtension,
  normalizeNigerianPhone,
  organisationStepSchema,
  registrationKey,
  sniffMime,
  splitHoneypot,
} from "../../lib/care/hmoApplication";

const organisation = {
  name: "Alpha Health HMO",
  nhiaLicenceNo: "NHIA/HMO/0123",
  cacNo: "RC 123456",
  enroleeBand: "5,000-20,000",
  yearsBand: "5-10 years",
  address: "12 Broad Street, Lagos Island",
  state: "Lagos",
  website: "",
};
const contact = { firstName: "Ada", lastName: "Okoro", role: "Head of Medical Services", email: "Ada@AlphaHMO.ng", phone: "0803 123 4567", whatsapp: "" };
const documents = [
  { kind: "nhia_licence", storageId: "kg2abc", filename: "licence.pdf" },
  { kind: "cac_certificate", storageId: "kg2def", filename: "cac.jpg" },
];

describe("phone numbers", () => {
  it("normalises Nigerian numbers to +234", () => {
    for (const raw of ["08031234567", "0803 123 4567", "2348031234567", "+234 803 123 4567", "+234-803-123-4567", "8031234567", "002348031234567"]) {
      expect(normalizeNigerianPhone(raw)).toBe("+2348031234567");
    }
  });
  it("rejects anything else", () => {
    for (const raw of ["", "12345", "0803123456", "+44 20 7946 0958", "08031234567x", "abc"]) {
      expect(normalizeNigerianPhone(raw)).toBeNull();
    }
  });
});

describe("form rules", () => {
  it("has the 36 states and the FCT", () => {
    expect(NIGERIAN_STATES).toHaveLength(37);
  });

  it("accepts a complete organisation step and drops an empty website", () => {
    const parsed = organisationStepSchema.parse(organisation);
    expect(parsed.website).toBeUndefined();
  });

  it("explains a missing field in plain words", () => {
    const res = organisationStepSchema.safeParse({ ...organisation, nhiaLicenceNo: " " });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toBe("Enter your NHIA operating licence number.");
  });

  it("rejects a state that isn't Nigerian and a bad website", () => {
    expect(organisationStepSchema.safeParse({ ...organisation, state: "Accra" }).success).toBe(false);
    expect(organisationStepSchema.safeParse({ ...organisation, website: "not a site" }).success).toBe(false);
    expect(organisationStepSchema.safeParse({ ...organisation, website: "www.alphahmo.ng" }).success).toBe(true);
  });

  it("normalises the contact step (email lower-case, phones to +234)", () => {
    const parsed = contactStepSchema.parse({ ...contact, whatsapp: "0812 261 5453" });
    expect(parsed.email).toBe("ada@alphahmo.ng");
    expect(parsed.phone).toBe("+2348031234567");
    expect(parsed.whatsapp).toBe("+2348122615453");
  });

  it("rejects a bad email or phone", () => {
    expect(contactStepSchema.safeParse({ ...contact, email: "ada@" }).success).toBe(false);
    expect(contactStepSchema.safeParse({ ...contact, phone: "12345" }).success).toBe(false);
  });

  it("requires consent and both required documents, once each", () => {
    const ok = applicationSubmissionSchema.safeParse({ organisation, contact, documents, consent: true });
    expect(ok.success).toBe(true);
    expect(applicationSubmissionSchema.safeParse({ organisation, contact, documents, consent: false }).success).toBe(false);
    const missing = applicationSubmissionSchema.safeParse({ organisation, contact, documents: documents.slice(0, 1), consent: true });
    expect(missing.error?.issues.map((i) => i.message)).toContain("Upload your CAC certificate.");
    const twice = applicationSubmissionSchema.safeParse({ organisation, contact, documents: [...documents, documents[0]], consent: true });
    expect(twice.success).toBe(false);
  });

  it("treats a filled honeypot as invalid", () => {
    // The hidden anti-bot field is taken out before the form is checked (splitHoneypot)
    expect(splitHoneypot({ organisation, contact, hp: "x" })).toEqual({ honeypot: true, rest: { organisation, contact } });
    expect(splitHoneypot({ organisation, companyFax: "Acme Ltd" }).honeypot).toBe(true);
    expect(splitHoneypot({ organisation, hp: "", companyFax: "  " }).honeypot).toBe(false);
    expect(splitHoneypot(null)).toEqual({ honeypot: false, rest: null });
  });

  it("compares registration numbers without case or punctuation", () => {
    expect(registrationKey("rc 123-456")).toBe(registrationKey("RC123456"));
  });
});

describe("files", () => {
  it("allows PDF, JPG and PNG up to 5 MB", () => {
    expect(fileProblem({ name: "licence.PDF", type: "application/pdf", size: 1000 })).toBeNull();
    expect(fileProblem({ name: "cac.jpeg", type: "image/jpeg", size: 5 * 1024 * 1024 })).toBeNull();
    expect(fileProblem({ name: "cac.png", type: "", size: 10 })).toBeNull();
  });
  it("refuses other types, empty files and big files", () => {
    expect(fileProblem({ name: "run.exe", type: "application/octet-stream", size: 10 })).toMatch(/PDF, JPG or PNG/);
    expect(fileProblem({ name: "x.pdf", type: "text/html", size: 10 })).toMatch(/PDF, JPG or PNG/);
    expect(fileProblem({ name: "x.pdf", type: "application/pdf", size: 0 })).toMatch(/empty/);
    expect(fileProblem({ name: "x.pdf", type: "application/pdf", size: 5 * 1024 * 1024 + 1 })).toMatch(/5 MB/);
  });
  it("reads the real type from the first bytes", () => {
    expect(sniffMime(new TextEncoder().encode("%PDF-1.7 rest"))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(new TextEncoder().encode("<html>"))).toBeNull();
    expect(sniffMime(new TextEncoder().encode("MZ\x90\x00"))).toBeNull();
  });
  it("insists the real type matches the file name", () => {
    expect(mimeMatchesExtension("application/pdf", "a.pdf")).toBe(true);
    expect(mimeMatchesExtension("image/jpeg", "a.JPG")).toBe(true);
    expect(mimeMatchesExtension("image/png", "a.pdf")).toBe(false);
  });
});
