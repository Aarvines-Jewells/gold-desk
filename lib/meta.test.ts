import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldsFromLeadRecord, mockLeadFromPayload, parseInstagramMessages, parseLeadgenEvents, parseWhatsAppMessages,
} from "./meta.ts";
import { whatsappCloudPayload } from "./whatsapp.ts";

test("leadgen events expose leadgen_id", () => {
  const events = parseLeadgenEvents({
    object: "page",
    entry: [{ id: "page-1", changes: [{ field: "leadgen", value: { leadgen_id: "lg-22", form_id: "f1", ad_id: "ad9" } }] }],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].leadgenId, "lg-22");
});

test("Graph lead fields and the test-mode mock", () => {
  const fields = fieldsFromLeadRecord({
    field_data: [
      { name: "full_name", values: ["Riya Sharma"] },
      { name: "phone_number", values: ["+91 98111 22334"] },
      { name: "post_code", values: ["122001"] },
    ],
    campaign_name: "Gurugram gold",
  }, "lg-22");
  assert.equal(fields.name, "Riya Sharma");
  assert.equal(fields.phone, "9811122334");
  assert.equal(fields.pincode, "122001");

  const mock = mockLeadFromPayload({
    _test_lead: { name: "Test", phone: "9811122334", pincode: "122001" },
  }, "lg-22");
  assert.equal(mock?.phone, "9811122334");
});

test("WhatsApp Cloud and Instagram inbound messages", () => {
  const wa = parseWhatsAppMessages({
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        value: {
          contacts: [{ wa_id: "919811122334", profile: { name: "Asha" } }],
          messages: [{ from: "919811122334", id: "wamid.1", text: { body: "22K rate?" } }],
        },
      }],
    }],
  });
  assert.equal(wa[0].channel, "whatsapp");
  assert.equal(wa[0].phone, "9811122334");
  assert.equal(wa[0].name, "Asha");

  const ig = parseInstagramMessages({
    object: "instagram",
    entry: [{ messaging: [{ sender: { id: "178414000" }, message: { mid: "m1", text: "hello" } }] }],
  });
  assert.equal(ig[0].channel, "instagram");
  assert.equal(ig[0].text, "hello");
});

test("WhatsApp Cloud API text payload uses Meta's official shape", () => {
  const prev = process.env.WHATSAPP_TEMPLATE_NAME;
  delete process.env.WHATSAPP_TEMPLATE_NAME;
  const payload = whatsappCloudPayload("9811122334", "Your slip is ready");
  assert.equal(payload.messaging_product, "whatsapp");
  assert.equal(payload.type, "text");
  assert.equal((payload.text as { body: string }).body, "Your slip is ready");
  if (prev === undefined) delete process.env.WHATSAPP_TEMPLATE_NAME;
  else process.env.WHATSAPP_TEMPLATE_NAME = prev;
});
