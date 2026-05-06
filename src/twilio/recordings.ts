import type { CliResult } from "../types";
import { execTwilio } from "./cli";

export interface TwilioRecording {
  sid: string;
  callSid: string;
  duration: string;
  dateCreated: string;
  status: string;
  uri: string;
  accountSid: string;
}

export async function startRecording(
  callSid: string
): Promise<CliResult<TwilioRecording>> {
  return execTwilio<TwilioRecording>([
    "api",
    "core",
    "calls",
    "recordings",
    "create",
    "--call-sid",
    callSid,
  ]);
}

export async function stopRecording(
  callSid: string,
  recordingSid: string
): Promise<CliResult<TwilioRecording>> {
  return execTwilio<TwilioRecording>([
    "api",
    "core",
    "calls",
    "recordings",
    "update",
    "--call-sid",
    callSid,
    "--sid",
    recordingSid,
    "--status",
    "stopped",
  ]);
}

export async function listRecordings(): Promise<CliResult<TwilioRecording[]>> {
  return execTwilio<TwilioRecording[]>([
    "api",
    "core",
    "recordings",
    "list",
    "--limit",
    "20",
  ]);
}
