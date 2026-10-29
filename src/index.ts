// Public API surface. Drivers and helpers live here for importability.

export { LinkSystemHub, openHubDevice, setColor, setSpeed, intToByteArray, processMultiChunkPacket, parseFirmware, containsPump, VIDEO_ID, HUB_PRODUCT_ID, DEFAULT_COLOR, DEFAULT_FAN_PERCENT, DEFAULT_PUMP_PERCENT } from "./hub";
export type { HidDevice, HidInfo, LinkDevice } from "./hub";
export { parseColorSpec, modifyBrightness, rgbToHsl, hslToRgb } from "./color";
export type { RGBColor, HSLColor } from "./color";
export { listProfiles, getProfile, profileNames, DEFAULT_PROFILE } from "./profiles";
export type { ColorProfile } from "./profiles";
export { EFFECTS, getEffect, effectNames, renderEffect } from "./effects";
export type { EffectDef, LedLayout } from "./effects";
export { CURVES, getCurve, curveNames, evaluateCurve, DEFAULT_CURVE } from "./curves";
export type { FanCurve, FanCurvePoint } from "./curves";
export { GpuModel, pollGpu, parseNvidiaSmiLine } from "./gpu";
export type { GpuSample, GpuModelOptions, GpuRunner } from "./gpu";
export { readPumpRpm, setPumpPercent, COMMANDER_CORE_PID } from "./pump";
export type { PumpState } from "./pump";