// Pure XML helpers. The TwiML is served by voice-server.ts; these
// functions just produce the strings.

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Used by /voice/inbound and /voice/outbound. Twilio fetches this,
// then opens the WebSocket and starts streaming bidirectional audio.
export function twimlConnectStream(wsHost: string, agentId: string): string {
  const url = `wss://${wsHost}/agent/${encodeURIComponent(agentId)}`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${escape(url)}"/></Connect></Response>`;
}

// Used to park a second incoming call while the agent is busy.
// The conference is per-call so two parked callers don't end up
// talking to each other. waitUrl plays hold music until someone joins.
export function twimlParkConference(callSid: string, waitUrl?: string): string {
  const room = escape(`park-${callSid}`);
  const wait = waitUrl ? ` waitUrl="${escape(waitUrl)}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial><Conference startConferenceOnEnter="true" endConferenceOnExit="true"${wait}>${room}</Conference></Dial></Response>`;
}

// Last-resort fallback for the (rare) third concurrent call.
export function twimlReject(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>`;
}

// DND mode — politely reject with a message then hang up.
export function twimlDnd(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">The person you are trying to reach is unavailable. Please try again later.</Say><Hangup/></Response>`;
}

// Two-stage inbound: keep the caller waiting while the agent decides to answer.
// Plays a brief message then pauses. If the agent doesn't answer within the
// timeout, the caller hears an unavailable message and the call ends.
export function twimlRingWait(timeoutSeconds: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">Please hold while we connect you.</Say><Pause length="${timeoutSeconds}"/><Say voice="alice">The person you are calling is unavailable. Goodbye.</Say><Hangup/></Response>`;
}

// Hold music for the conference waitUrl. Twilio's hold music demo TwiML.
export const DEFAULT_HOLD_MUSIC_TWIML_URL =
  "http://twimlets.com/holdmusic?Bucket=com.twilio.music.classical";
