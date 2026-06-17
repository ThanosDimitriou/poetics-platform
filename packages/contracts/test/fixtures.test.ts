import commandFixture from '../fixtures/command.launch.json';
import heartbeatFixture from '../fixtures/heartbeat.playing.json';
import pairFixture from '../fixtures/pair-response.with-realtime.json';
import presenceFixture from '../fixtures/presence.idle.json';
import telemetryFixture from '../fixtures/telemetry.playing.json';
import {
  DeviceCommandSchema,
  HeartbeatResponseSchema,
  PairResponseSchema,
  PresenceStateSchema,
  TelemetryPayloadSchema
} from '../src';

describe('contract fixtures', () => {
  it('validates pair response fixture', () => {
    expect(() => PairResponseSchema.parse(pairFixture)).not.toThrow();
  });

  it('validates heartbeat response fixture', () => {
    expect(() => HeartbeatResponseSchema.parse(heartbeatFixture)).not.toThrow();
  });

  it('validates command fixture', () => {
    expect(() => DeviceCommandSchema.parse(commandFixture)).not.toThrow();
  });

  it('validates telemetry fixture', () => {
    expect(() => TelemetryPayloadSchema.parse(telemetryFixture)).not.toThrow();
  });

  it('validates presence fixture', () => {
    expect(() => PresenceStateSchema.parse(presenceFixture)).not.toThrow();
  });
});