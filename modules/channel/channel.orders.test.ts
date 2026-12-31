import { expect, it } from 'vitest';
import { ChannelDTO } from './channel.dto';
import { orderOf, problemIn, spoken, takes } from './channel.orders';
import type { ChannelTarget, Message } from './channel.types';

const target = (input: Partial<ChannelTarget>): ChannelTarget => ({ to: [], url: '', secret: '', account: '', from: '', template: '', language: '', say: '', ...input });
const message: Message = { kind: 'DOWN', subject: 'Tom & Jerry <shop> is down', text: 'Since 10:00:\n\n- Shop:   Timeout\n', data: { watches: [{ site: 'Tom & Jerry' }, { site: 'Tom & Jerry' }, { site: 'Docs' }] } };
const now = new Date('2026-12-31T20:30:00Z');

it('Telegram and Slack get the text as text', () => {
  const telegram = orderOf('TELEGRAM', target({ secret: '1:a', to: ['-100'] }), message, now);
  expect(telegram.url).toBe('https://api.telegram.org/bot1:a/sendMessage');
  expect(JSON.parse(telegram.body!)).toEqual({ chat_id: '-100', text: 'Tom & Jerry <shop> is down\n\nSince 10:00:\n\n- Shop:   Timeout' });
  expect(JSON.parse(orderOf('TELEGRAM', target({}), { ...message, text: 'x'.repeat(9_000) }, now).body!).text).toHaveLength(4_000);
  expect(JSON.parse(orderOf('SLACK', target({ url: 'https://hooks.slack.com/x' }), message, now).body!)).toMatchObject({ mrkdwn: false, text: expect.stringContaining('Tom &amp; Jerry &lt;shop&gt; is down\n') });
});

it('WhatsApp gets a template whose value has no new lines', () => {
  const order = orderOf('WHATSAPP', target({ account: '42', secret: 'token', to: ['+905321234567'], template: 'alert', language: 'en_US' }), message, now);
  expect(order.headers).toMatchObject({ Authorization: 'Bearer token' });
  expect(JSON.parse(order.body!).template).toEqual({ name: 'alert', language: { code: 'en_US' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Tom & Jerry <shop> is down Since 10:00: - Shop: Timeout' }] }] });
});

it('calls say the sentence of the owner, and no name can break out of it', () => {
  const say = '{sites} is down. <Hangup/>';
  expect(spoken(say, message)).toBe('Tom & Jerry, Docs is down. <Hangup/>');
  expect(spoken('{sites}', { kind: 'DOWN', data: { watches: ['a', 'b', 'c', 'd', 'e'].map((site) => ({ site })) } })).toBe('a, b, c, +2');
  const twilio = new URLSearchParams(orderOf('TWILIO_CALL', target({ account: 'AC1', secret: 's', from: '+15005550006', to: ['+905321234567'], language: 'en-US', say }), message, now).body);
  expect([twilio.get('To'), twilio.get('From')]).toEqual(['+905321234567', '+15005550006']);
  expect(twilio.get('Twiml')).toBe('<Response><Pause length="1"/><Say language="en-US" loop="2">Tom &amp; Jerry, Docs is down. &lt;Hangup/&gt;</Say></Response>');
  const netgsm = orderOf('NETGSM_CALL', target({ account: 'u', secret: 'p<', to: ['+905321234567'], say }), message, now).body!;
  // 23:30 in Istanbul, so the end is in the next year.
  expect(netgsm).toContain('<password>p&lt;</password><startdate>31122026</startdate><starttime>2330</starttime><stopdate>01012027</stopdate><stoptime>0031</stoptime>');
  expect(netgsm).toContain('<text>Tom &amp; Jerry, Docs is down. &lt;Hangup/&gt;</text><no>5321234567</no>');
});

it('knows from the answers what went wrong', () => {
  const said = (kind: Parameters<typeof problemIn>[0], status: number, text: string) => problemIn(kind, { failure: null, status, text });
  expect(said('TELEGRAM', 200, '{"ok":true}')).toBeNull();
  expect(said('TELEGRAM', 401, '{"ok":false,"error_code":401,"description":"Unauthorized"}')).toBe('Answered with 401: Unauthorized');
  expect(said('SLACK', 404, 'no_service')).toBe('Answered with 404: no_service');
  expect(said('WHATSAPP', 400, '{"error":{"message":"Invalid parameter","code":100}}')).toBe('Answered with 400: Invalid parameter');
  expect(said('TWILIO_CALL', 502, '<html>')).toBe('Answered with 502');
  expect(said('NETGSM_CALL', 200, '00 175343083')).toBeNull();
  expect(said('NETGSM_CALL', 200, '30')).toContain('password is wrong');
  expect(said('NETGSM_CALL', 200, '')).toBe('Netgsm: Answered with nothing');
});

it('a telephone does not ring for good news', () => {
  expect([takes('NETGSM_CALL', 'UP'), takes('TWILIO_CALL', 'SLOW'), takes('TWILIO_CALL', 'DOWN'), takes('TELEGRAM', 'UP')]).toEqual([false, false, true, true]);
});

it('refuses what a service would not understand', () => {
  const wrong = (input: object) => ChannelDTO.safeParse({ name: 'x', ...input }).error?.issues.map(({ path }) => path[0]);
  expect(wrong({ channelKind: 'TWILIO_CALL', account: 'x', secret: 's', from: '0532', to: '+905321234567', language: 'en-US', say: 'x' })).toEqual(['account', 'from']);
  expect(wrong({ channelKind: 'NETGSM_CALL', account: 'u', to: '+15005550006', say: 'x' })).toEqual(['to']);
  expect(wrong({ channelKind: 'SLACK', url: 'https://example.com/' })).toEqual(['url']);
  expect(wrong({ channelKind: 'TELEGRAM', to: '1234, 5678' })).toEqual(['to']);
  expect(wrong({ channelKind: 'EMAIL', to: 'a@example.com, b' })).toEqual(['to']);
  expect(wrong({ channelKind: 'WHATSAPP', account: '12345', to: '+905321234567', template: 'alert', language: 'en_US' })).toBeUndefined();
});
