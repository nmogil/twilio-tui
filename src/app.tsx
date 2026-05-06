import { useState, useCallback, useEffect } from "react";
import { useFocus } from "./hooks/use-focus";
import { useMessages } from "./hooks/use-messages";
import { useCalls } from "./hooks/use-calls";
import { usePhoneNumbers } from "./hooks/use-phone-numbers";
import { useSendMessage } from "./hooks/use-send-message";
import { useMakeCall } from "./hooks/use-make-call";
import { useUpdateNumber } from "./hooks/use-update-number";
import { useUpdateCall } from "./hooks/use-update-call";
import { usePurchaseNumber } from "./hooks/use-purchase-number";
import { useProfiles } from "./hooks/use-profiles";
import { useSwitchProfile } from "./hooks/use-switch-profile";
import { useVoice } from "./hooks/use-voice";
import { TopBar } from "./components/top-bar";
import { StatusBar } from "./components/status-bar";
import { IncomingCallBanner } from "./components/incoming-call-banner";
import { SmsNotificationBanner } from "./components/sms-notification-banner";
import { MessagesView } from "./components/messages-view";
import { CallsView } from "./components/calls-view";
import { NumbersView } from "./components/numbers-view";
import { useDebuggerLogs } from "./hooks/use-debugger-logs";
import { LogsView } from "./components/logs-view";
import { AccountView } from "./components/account-view";
import { colors, FAST_POLL_INTERVAL_MS } from "./constants";
import type { TabId, NumbersMode, MessagesMode, CallUpdateParams } from "./types";

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("messages");
  const [numbersMode, setNumbersMode] = useState<NumbersMode>("manage");
  const [messagesMode, setMessagesMode] = useState<MessagesMode>("conversations");
  const [logsFastRefresh, setLogsFastRefresh] = useState(false);
  const subMode = (() => {
    if (activeTab === "numbers" && numbersMode === "search") return "search";
    if (activeTab === "messages" && messagesMode === "compose") return "compose";
    return undefined;
  })();
  const { zone, focusZone } = useFocus(activeTab, subMode);
  const { messages, loading: messagesLoading, error: messagesError, lastRefresh: messagesLastRefresh, refresh: refreshMessages } = useMessages();
  const { calls, loading: callsLoading, error: callsError, lastRefresh: callsLastRefresh, hasActiveCalls, refresh: refreshCalls } = useCalls();
  const {
    numbers: phoneNumbers,
    loading: numbersLoading,
    error: numbersError,
    lastRefresh: numbersLastRefresh,
    refresh: refreshNumbers,
  } = usePhoneNumbers();

  const logsPollInterval = logsFastRefresh ? FAST_POLL_INTERVAL_MS : undefined;
  const {
    logs: debuggerLogs,
    loading: logsLoading,
    error: logsError,
    lastRefresh: logsLastRefresh,
    refresh: refreshLogs,
  } = useDebuggerLogs(logsPollInterval);
  const {
    profiles,
    balance,
    usage,
    loading: profilesLoading,
    error: profilesError,
    lastRefresh: profilesLastRefresh,
    refresh: refreshProfiles,
  } = useProfiles();

  const onSendSuccess = useCallback(() => {
    refreshMessages();
  }, [refreshMessages]);

  const { send, sending, error: sendError } = useSendMessage({ onSuccess: onSendSuccess });

  const onCallSuccess = useCallback(() => {
    refreshCalls();
  }, [refreshCalls]);

  const { call, calling, error: callError } = useMakeCall({ onSuccess: onCallSuccess });

  const onUpdateNumberSuccess = useCallback(() => {
    refreshNumbers();
  }, [refreshNumbers]);

  const { update: updateNumber, updating, error: updateError } = useUpdateNumber({
    onSuccess: onUpdateNumberSuccess,
  });

  const onUpdateCallSuccess = useCallback(() => {
    refreshCalls();
  }, [refreshCalls]);

  const { update: updateCallAction, updating: updatingCall, error: updateCallError } = useUpdateCall({
    onSuccess: onUpdateCallSuccess,
  });

  const voice = useVoice();

  useEffect(() => {
    if (process.env.TWILIO_TUI_AUTO_START === "0") return;
    if (voice.status === "stopped") {
      void voice.start();
    }
  }, []);

  useEffect(() => {
    if (voice.inboundSms) {
      refreshMessages();
    }
  }, [voice.inboundSms, refreshMessages]);

  const handleVoiceStart = useCallback(() => {
    void voice.start();
  }, [voice]);
  const handleVoiceStop = useCallback(() => {
    void voice.stop();
  }, [voice]);
  const handleVoiceToggleMute = useCallback(() => {
    voice.toggleMute();
  }, [voice]);
  const handleVoiceVolumeUp = useCallback(() => {
    voice.volumeUp();
  }, [voice]);
  const handleVoiceVolumeDown = useCallback(() => {
    voice.volumeDown();
  }, [voice]);
  const handleVoiceToggleRecording = useCallback(() => {
    void voice.toggleRecording();
  }, [voice]);
  const handleVoiceToggleDnd = useCallback(() => {
    voice.toggleDnd();
  }, [voice]);
  const handleVoiceDtmf = useCallback(
    (digit: string) => {
      voice.sendDtmf(digit);
    },
    [voice]
  );
  const handleAnswerIncoming = useCallback(() => {
    voice.answerIncoming();
  }, [voice]);
  const handleRejectIncoming = useCallback(() => {
    void voice.rejectIncoming();
  }, [voice]);
  const handleVoiceSwap = useCallback(() => {
    void voice.swapToParked();
  }, [voice]);
  const handleDismissSms = useCallback(() => {
    voice.dismissSms();
  }, [voice]);
  const handleReplySms = useCallback(() => {
    voice.dismissSms();
    setActiveTab("messages");
    setMessagesMode("compose");
  }, [voice]);

  const onPurchaseSuccess = useCallback(() => {
    refreshNumbers();
    setNumbersMode("manage");
  }, [refreshNumbers]);

  const { purchase: purchaseNumber, purchasing, error: purchaseError } = usePurchaseNumber({
    onSuccess: onPurchaseSuccess,
  });

  const handlePurchase = useCallback(
    (phoneNumber: string) => {
      purchaseNumber(phoneNumber);
    },
    [purchaseNumber]
  );

  const onSwitchSuccess = useCallback(() => {
    refreshProfiles();
    refreshMessages();
    refreshCalls();
    refreshNumbers();
    refreshLogs();
  }, [refreshProfiles, refreshMessages, refreshCalls, refreshNumbers, refreshLogs]);

  const { switchProfile: doSwitchProfile, switching, error: switchError } = useSwitchProfile({
    onSuccess: onSwitchSuccess,
  });

  const handleUpdate = useCallback(
    (sid: string, updates: { friendlyName?: string; voiceUrl?: string; smsUrl?: string }) => {
      updateNumber(sid, updates);
    },
    [updateNumber]
  );

  const handleSend = useCallback(
    (from: string, to: string, body: string) => {
      send(from, to, body);
    },
    [send]
  );

  const handleCall = useCallback(
    (from: string, to: string, url: string) => {
      call(from, to, url);
    },
    [call]
  );

  const handleUpdateCall = useCallback(
    (sid: string, params: CallUpdateParams) => {
      updateCallAction(sid, params);
    },
    [updateCallAction]
  );

  const handleLogsFastRefreshChange = useCallback((fast: boolean) => {
    setLogsFastRefresh(fast);
  }, []);

  const lastRefresh =
    activeTab === "calls" ? callsLastRefresh :
    activeTab === "numbers" ? numbersLastRefresh :
    activeTab === "logs" ? logsLastRefresh :
    activeTab === "account" ? profilesLastRefresh :
    messagesLastRefresh;

  const activeError =
    activeTab === "calls" ? callsError :
    activeTab === "numbers" ? numbersError :
    activeTab === "logs" ? logsError :
    activeTab === "account" ? profilesError :
    messagesError;

  return (
    <box
      style={{
        flexDirection: "column",
        backgroundColor: colors.bg,
        width: "100%",
        height: "100%",
      }}
    >
      <TopBar
        activeTab={activeTab}
        focused={zone === "tabs"}
        onTabChange={setActiveTab}
      />

      {voice.incomingCallSid && voice.incomingFrom && voice.incomingStartedAt && (
        <IncomingCallBanner
          from={voice.incomingFrom}
          startedAt={voice.incomingStartedAt}
          onAnswer={handleAnswerIncoming}
          onReject={handleRejectIncoming}
        />
      )}

      {voice.inboundSms && (
        <SmsNotificationBanner
          sms={voice.inboundSms}
          onDismiss={handleDismissSms}
          onReply={handleReplySms}
        />
      )}

      {activeTab === "messages" ? (
        <MessagesView
          messages={messages}
          messagesLoading={messagesLoading}
          messagesError={messagesError}
          phoneNumbers={phoneNumbers}
          zone={zone}
          sending={sending}
          sendError={sendError}
          onSend={handleSend}
          messagesMode={messagesMode}
          onModeChange={setMessagesMode}
        />
      ) : activeTab === "calls" ? (
        <CallsView
          calls={calls}
          callsLoading={callsLoading}
          callsError={callsError}
          phoneNumbers={phoneNumbers}
          zone={zone}
          calling={calling}
          callError={callError}
          onCall={handleCall}
          onUpdateCall={handleUpdateCall}
          updatingCall={updatingCall}
          updateCallError={updateCallError}
          voiceStatus={voice.status}
          voicePublicUrl={voice.publicUrl}
          outboundTwimlUrl={voice.outboundTwimlUrl}
          voiceActiveCallSid={voice.activeCallSid}
          voiceParkedCallSid={voice.parkedCallSid}
          voiceMuted={voice.muted}
          voiceOutputVolume={voice.outputVolume}
          voiceAudioLevels={voice.audioLevels}
          voiceRecording={voice.recording}
          voiceDndEnabled={voice.dndEnabled}
          voiceError={voice.error}
          onVoiceStart={handleVoiceStart}
          onVoiceStop={handleVoiceStop}
          onVoiceToggleMute={handleVoiceToggleMute}
          onVoiceVolumeUp={handleVoiceVolumeUp}
          onVoiceVolumeDown={handleVoiceVolumeDown}
          onVoiceToggleRecording={handleVoiceToggleRecording}
          onVoiceToggleDnd={handleVoiceToggleDnd}
          onVoiceDtmf={handleVoiceDtmf}
          onVoiceSwap={handleVoiceSwap}
        />
      ) : activeTab === "numbers" ? (
        <NumbersView
          numbers={phoneNumbers}
          numbersLoading={numbersLoading}
          numbersError={numbersError}
          zone={zone}
          updating={updating}
          updateError={updateError}
          onUpdate={handleUpdate}
          purchasing={purchasing}
          purchaseError={purchaseError}
          onPurchase={handlePurchase}
          numbersMode={numbersMode}
          onModeChange={setNumbersMode}
          inboundTwimlUrl={voice.inboundTwimlUrl}
          voiceReady={voice.status === "ready" || voice.status === "in-call"}
        />
      ) : activeTab === "logs" ? (
        <LogsView
          logs={debuggerLogs}
          logsLoading={logsLoading}
          logsError={logsError}
          zone={zone}
          onFastRefreshChange={handleLogsFastRefreshChange}
        />
      ) : (
        <AccountView
          profiles={profiles}
          balance={balance}
          usage={usage}
          profilesLoading={profilesLoading}
          profilesError={profilesError}
          phoneNumberCount={phoneNumbers.length}
          zone={zone}
          switching={switching}
          switchError={switchError}
          onSwitch={doSwitchProfile}
        />
      )}

      <StatusBar
        lastRefresh={lastRefresh}
        sending={sending || calling || updating || updatingCall || switching || purchasing}
        error={activeError}
      />
    </box>
  );
}
