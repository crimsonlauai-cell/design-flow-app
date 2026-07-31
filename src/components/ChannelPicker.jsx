import { Input, Select } from './ui';

// ---------------------------------------------------------------------------
// Shared "Channel" picker — how a document or comment was received. Used by both
// Incoming Materials and External Review. "Others" reveals a free-text box.
// ---------------------------------------------------------------------------

export const CHANNELS = ['Whatsapp', 'Email', 'DMS', 'By Hand/USB', 'Others'];
export const CHANNEL_OTHERS = 'Others';

export const isPresetChannel = (c) => CHANNELS.includes(c) && c !== CHANNEL_OTHERS;
export const resolveChannel = (ch, other) => (ch === CHANNEL_OTHERS ? String(other || '').trim() : ch);

export default function ChannelPicker({ channel, otherChannel, onChannel, onOther, className, label = 'Channel' }) {
  return (
    <div className={className}>
      <Select label={label} options={CHANNELS} value={channel} onChange={(e) => onChannel(e.target.value)} />
      {channel === CHANNEL_OTHERS && (
        <Input
          className="mt-2"
          placeholder="Specify channel…"
          value={otherChannel}
          onChange={(e) => onOther(e.target.value)}
        />
      )}
    </div>
  );
}
