import { execTwilio } from "../twilio/cli";
import { vlog } from "./log";

interface RawPhoneNumber {
  sid: string;
  phoneNumber: string;
  friendlyName: string;
  voiceUrl: string | null;
  voiceMethod: string | null;
  smsUrl: string | null;
  smsMethod: string | null;
  statusCallback: string | null;
  statusCallbackMethod: string | null;
  capabilities?: {
    voice?: boolean;
  };
}

export interface OriginalWebhooks {
  sid: string;
  phoneNumber: string;
  voiceUrl: string;
  voiceMethod: string;
  smsUrl: string;
  smsMethod: string;
  statusCallback: string;
  statusCallbackMethod: string;
}

export interface BindResult {
  bound: Array<{ sid: string; phoneNumber: string }>;
  skipped: Array<{ sid: string; phoneNumber: string; reason: string }>;
  errors: Array<{ sid: string; phoneNumber: string; error: string }>;
  originals: OriginalWebhooks[];
}

const TWILIO_DEFAULT_VOICE_URLS = [
  "https://demo.twilio.com/welcome/voice/",
  "",
];

export async function autoBind(publicUrl: string): Promise<BindResult> {
  const result: BindResult = { bound: [], skipped: [], errors: [], originals: [] };

  const listResult = await execTwilio<RawPhoneNumber[]>([
    "api", "core", "incoming-phone-numbers", "list",
  ]);
  if (!listResult.ok) {
    result.errors.push({ sid: "", phoneNumber: "", error: listResult.error });
    return result;
  }

  let numbers = listResult.data;

  const filterEnv = process.env.TWILIO_TUI_BIND_NUMBERS;
  if (filterEnv) {
    const allowed = new Set(filterEnv.split(",").map((n) => n.trim()));
    numbers = numbers.filter((n) => allowed.has(n.phoneNumber));
  }

  const forceBind = process.env.TWILIO_TUI_FORCE_BIND === "1";
  const voiceInboundUrl = `${publicUrl}/voice/inbound`;
  const smsInboundUrl = `${publicUrl}/sms/inbound`;
  const statusCallbackUrl = `${publicUrl}/voice/status`;

  for (const num of numbers) {
    if (num.capabilities && num.capabilities.voice === false) {
      result.skipped.push({ sid: num.sid, phoneNumber: num.phoneNumber, reason: "no voice capability" });
      continue;
    }

    const existingUrl = num.voiceUrl ?? "";
    if (existingUrl && !TWILIO_DEFAULT_VOICE_URLS.includes(existingUrl) && !forceBind) {
      result.skipped.push({
        sid: num.sid,
        phoneNumber: num.phoneNumber,
        reason: `existing webhook: ${existingUrl}`,
      });
      continue;
    }

    result.originals.push({
      sid: num.sid,
      phoneNumber: num.phoneNumber,
      voiceUrl: num.voiceUrl ?? "",
      voiceMethod: num.voiceMethod ?? "POST",
      smsUrl: num.smsUrl ?? "",
      smsMethod: num.smsMethod ?? "POST",
      statusCallback: num.statusCallback ?? "",
      statusCallbackMethod: num.statusCallbackMethod ?? "POST",
    });

    const updateResult = await execTwilio([
      "api", "core", "incoming-phone-numbers", "update",
      "--sid", num.sid,
      "--voice-url", voiceInboundUrl,
      "--voice-method", "POST",
      "--sms-url", smsInboundUrl,
      "--sms-method", "POST",
      "--status-callback", statusCallbackUrl,
      "--status-callback-method", "POST",
    ]);

    if (updateResult.ok) {
      result.bound.push({ sid: num.sid, phoneNumber: num.phoneNumber });
      vlog("bind", `bound ${num.phoneNumber} → ${voiceInboundUrl}`);
    } else {
      result.errors.push({ sid: num.sid, phoneNumber: num.phoneNumber, error: updateResult.error });
    }
  }

  return result;
}

export async function autoUnbind(originals: OriginalWebhooks[]): Promise<void> {
  for (const orig of originals) {
    const args = [
      "api", "core", "incoming-phone-numbers", "update",
      "--sid", orig.sid,
      "--voice-url", orig.voiceUrl || "",
      "--voice-method", orig.voiceMethod,
      "--sms-url", orig.smsUrl || "",
      "--sms-method", orig.smsMethod,
      "--status-callback", orig.statusCallback || "",
      "--status-callback-method", orig.statusCallbackMethod,
    ];
    const result = await execTwilio(args);
    if (result.ok) {
      vlog("unbind", `restored ${orig.phoneNumber}`);
    } else {
      vlog("unbind", `failed to restore ${orig.phoneNumber}: ${result.error}`);
    }
  }
}
