import { useState, useEffect, useCallback } from "react";
import { useKeyboard } from "@opentui/react";
import { listAudioDevices, type AudioDeviceInfo } from "../voice/audio-device";
import { loadConfig, saveConfig } from "../config";
import { colors } from "../constants";

interface AudioSettingsProps {
  focused: boolean;
}

export function AudioSettings({ focused }: AudioSettingsProps) {
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedInput, setSelectedInput] = useState<string | undefined>();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const config = loadConfig();
    setSelectedInput(config.audio?.inputDevice);
    listAudioDevices().then((devs) => {
      setDevices(devs);
      setLoading(false);
      if (config.audio?.inputDevice) {
        const idx = devs.findIndex((d) => d.index === config.audio?.inputDevice);
        if (idx >= 0) setSelectedIndex(idx);
      }
    });
  }, []);

  const saveSelection = useCallback(
    (deviceIndex: string) => {
      const config = loadConfig();
      config.audio = { ...config.audio, inputDevice: deviceIndex };
      saveConfig(config);
      setSelectedInput(deviceIndex);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
    []
  );

  useKeyboard((key) => {
    if (!focused || devices.length === 0) return;

    if (key.name === "j" || key.name === "down") {
      setSelectedIndex((i) => Math.min(devices.length - 1, i + 1));
    } else if (key.name === "k" || key.name === "up") {
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (key.name === "return" || key.name === "space") {
      const dev = devices[selectedIndex];
      if (dev) saveSelection(dev.index);
    }
  });

  if (loading) {
    return (
      <box style={{ flexDirection: "column" }}>
        <text fg={colors.fgDark}>Scanning audio devices...</text>
      </box>
    );
  }

  if (devices.length === 0) {
    return (
      <box style={{ flexDirection: "column" }}>
        <text fg={colors.fgDark}>
          No audio devices found (is ffmpeg installed?)
        </text>
      </box>
    );
  }

  return (
    <box style={{ flexDirection: "column" }}>
      <text fg={colors.blue}>Audio Input Device</text>
      <text fg={colors.fgDark}>
        {saved ? "✓ Saved" : "Enter/Space to select"}
      </text>
      {devices.map((dev, i) => {
        const isSelected = dev.index === selectedInput;
        const isCursor = i === selectedIndex && focused;
        const prefix = isSelected ? "● " : "○ ";
        const fg = isSelected ? colors.green : colors.fg;
        return (
          <box
            key={dev.index}
            style={{
              flexDirection: "row",
              backgroundColor: isCursor ? colors.bgHighlight : undefined,
            }}
          >
            <text fg={fg}>
              {prefix}[{dev.index}] {dev.name}
            </text>
          </box>
        );
      })}
    </box>
  );
}
