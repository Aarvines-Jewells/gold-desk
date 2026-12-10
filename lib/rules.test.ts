import test from "node:test";
import assert from "node:assert/strict";
import {
  ageOn, fineDropPercent, isIfsc, isPan, isUpi, kycMissing, kycProblem, looksLikeAadhaar, mask, mobile,
  paymentProblem, readingStats, sameName, scaleUsable, signBlockers, todayIST, weighProblem, xrfUsable, type KycInput, type PayInput,
} from "./rules.ts";

test("PAN, IFSC and UPI formats", () => {
  assert.ok(isPan("ABCDE1234F"));
  assert.ok(!isPan("ABCDE12345"));
  assert.ok(isIfsc("HDFC0001234"));
  assert.ok(!isIfsc("HDFC1001234"));
  assert.ok(isUpi("guneet.k@okhdfcbank"));
  assert.ok(!isUpi("guneet"));
});

test("a full Aadhaar number is recognised however it is typed", () => {
  assert.ok(looksLikeAadhaar("1234 5678 9012"));
  assert.ok(looksLikeAadhaar("1234-5678-9012"));
  assert.ok(!looksLikeAadhaar("ABCDE1234F"));
  assert.ok(!looksLikeAadhaar("9012"));
});

test("mobile numbers", () => {
  assert.equal(mobile("98765 43210"), "9876543210");
  assert.equal(mobile("+91 9876543210"), "9876543210");
  assert.equal(mobile("09876543210"), "9876543210");
  assert.equal(mobile("5876543210"), null);
  assert.equal(mobile("98765"), null);
});

test("age and the India date", () => {
  assert.equal(ageOn("2008-12-11", "2026-12-10"), 17);
  assert.equal(ageOn("2008-12-10", "2026-12-10"), 18);
  assert.equal(todayIST(new Date("2026-12-10T19:00:00Z")), "2026-12-11");
});

test("the account holder must be the customer", () => {
  assert.ok(sameName("Guneet Kaur", "KAUR GUNEET"));
  assert.ok(sameName("Mrs. Guneet Kaur", "guneet  kaur"));
  assert.ok(!sameName("Guneet Kaur", "Harpreet Kaur"));
  assert.ok(!sameName("Guneet Kaur", "Guneet"));
});

test("masking keeps the last four characters", () => {
  assert.equal(mask("ABCDE1234F"), "XXXXXX234F");
  assert.equal(mask("50100123456789"), "XXXXXXXXXX6789");
});

const kyc: KycInput = {
  legal_name: "Guneet Kaur", dob: "1990-05-01", address: "12 Sector 46, Gurugram", id_type: "pan",
  id_number: "ABCDE1234F", aadhaar_last4: "", aadhaar_consent: false, data_consent: true,
};

test("KYC form checks", () => {
  const today = "2026-12-10";
  assert.equal(kycProblem(kyc, today), null);
  assert.match(kycProblem({ ...kyc, dob: "2010-01-01" }, today)!, /18 or older/);
  assert.match(kycProblem({ ...kyc, id_number: "ABCDE12345" }, today)!, /PAN is 5 letters/);
  assert.match(kycProblem({ ...kyc, id_type: "passport", id_number: "123456789012" }, today)!, /full Aadhaar/);
  assert.match(kycProblem({ ...kyc, aadhaar_last4: "9012" }, today)!, /consent/);
  assert.equal(kycProblem({ ...kyc, aadhaar_last4: "9012", aadhaar_consent: true }, today), null);
  assert.match(kycProblem({ ...kyc, aadhaar_last4: "123456789012", aadhaar_consent: true }, today)!, /last 4/);
  assert.match(kycProblem({ ...kyc, data_consent: false }, today)!, /agree/);
});

test("KYC is complete only with both photos and the staff check", () => {
  assert.deepEqual(kycMissing(null), ["Customer details and ID"]);
  assert.equal(kycMissing({ id_type: "pan", id_file: 1, photo_file: null, verified_by: null }).length, 2);
  assert.deepEqual(kycMissing({ id_type: "pan", id_file: 1, photo_file: 2, verified_by: 3 }), []);
});

const done = { id_type: "voter_id", id_file: 1, photo_file: 2, verified_by: 3 };

test("signing is blocked until every check passes", () => {
  const base = { total: 79316, panGate: 200000, flags: [], flagsReviewed: false };
  assert.equal(signBlockers({ ...base, kyc: null }).length, 1);
  assert.equal(signBlockers({ ...base, kyc: { ...done, photo_file: null, verified_by: null } }).length, 1);
  assert.deepEqual(signBlockers({ ...base, kyc: done }), []);
  // Above the PAN threshold a voter ID is not enough.
  assert.match(signBlockers({ ...base, kyc: done, total: 250000 })[0], /PAN or a Form 60/);
  assert.deepEqual(signBlockers({ ...base, kyc: { ...done, id_type: "pan" }, total: 250000 }), []);
  assert.match(signBlockers({ ...base, kyc: done, flags: ["hurry"] })[0], /Red flags/);
  assert.deepEqual(signBlockers({ ...base, kyc: done, flags: ["hurry"], flagsReviewed: true }), []);
});

test("a large melt loss needs approval", () => {
  // The worked example: 7.2 g of pure gold at the counter, 6.555 g after the melt.
  const drop = fineDropPercent(7.2, 6.555);
  assert.equal(drop.toFixed(2), "8.96");
  assert.equal(fineDropPercent(7.2, 7.3), 0);
  const base = { kyc: done, total: 79316, panGate: 200000, flags: [], flagsReviewed: false };
  assert.match(signBlockers({ ...base, melt: { dropPercent: drop, threshold: 5, approved: false } })[0], /8\.96%/);
  assert.deepEqual(signBlockers({ ...base, melt: { dropPercent: drop, threshold: 5, approved: true } }), []);
  assert.deepEqual(signBlockers({ ...base, melt: { dropPercent: 4, threshold: 5, approved: false } }), []);
});

const pay: PayInput = {
  mode: "imps", amount: 79316, holder_name: "Guneet Kaur", account_no: "50100123456789",
  account_no2: "50100123456789", ifsc: "HDFC0001234", upi_id: "", utr: "IMPS4321987650",
};

test("payment form checks", () => {
  assert.equal(paymentProblem(pay, 79316), null);
  assert.match(paymentProblem({ ...pay, amount: 80000 }, 79316)!, /left to pay/);
  assert.match(paymentProblem({ ...pay, account_no2: "50100123456780" }, 79316)!, /do not match/);
  assert.match(paymentProblem({ ...pay, ifsc: "HDFC1001234" }, 79316)!, /IFSC/);
  assert.match(paymentProblem({ ...pay, utr: "" }, 79316)!, /UTR/);
  assert.equal(paymentProblem({ ...pay, mode: "cash", amount: 5000, utr: "" }, 79316), null);
  assert.match(paymentProblem({ ...pay, mode: "upi" }, 79316)!, /UPI ID/);
  assert.equal(paymentProblem({ ...pay, mode: "upi", upi_id: "guneet@okhdfcbank" }, 79316), null);
});

test("two weighings must agree", () => {
  assert.equal(weighProblem(10, 10.02, 0.02), null);
  assert.match(weighProblem(10, 10.05, 0.02)!, /differ by 0\.050 g/);
  assert.match(weighProblem(10, 0, 0.02)!, /second time/);
});

test("purity is the average of the readings", () => {
  assert.deepEqual(readingStats([72]), { mean: 72, spread: 0 });
  assert.deepEqual(readingStats([72.4, 71.6, 72.3]), { mean: 72.1, spread: 0.8 });
});

test("a lapsed scale or a failed XRF check cannot be used", () => {
  assert.ok(scaleUsable({ active: true, valid_until: "2026-12-10" }, "2026-12-10"));
  assert.ok(!scaleUsable({ active: true, valid_until: "2026-12-09" }, "2026-12-10"));
  assert.ok(!scaleUsable({ active: false, valid_until: "2027-01-01" }, "2026-12-10"));
  assert.ok(xrfUsable({ active: true, check_passed: true }));
  assert.ok(!xrfUsable({ active: true, check_passed: null }));
});
