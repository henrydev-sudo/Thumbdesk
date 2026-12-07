import { randomBytes } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

/*
 * A small SMTP client for the few emails ThumbDesk sends (password resets). Built on node:net and
 * node:tls so no mail library is needed (CLAUDE.md allows no new dependency). It speaks enough of
 * RFC 5321: EHLO, STARTTLS, AUTH PLAIN, one message to one recipient. TLS is required except to
 * a server on this machine (a local relay, or the fake server in the tests).
 */

export type SmtpSettings = { host: string; port: number; isImplicitTls: boolean; user: string | null; password: string | null };
export type MailMessage = { from: string; to: string; subject: string; text: string };

const TIMEOUT_MS = 20_000;

/** smtp://user:pass@host:587 (STARTTLS) or smtps://user:pass@host:465 (TLS from the start). */
export function parseSmtpUrl(value: string): SmtpSettings {
  const url = new URL(value);
  if (url.protocol !== 'smtp:' && url.protocol !== 'smtps:') throw new Error('SMTP_URL must start with smtp:// or smtps://');
  const isImplicitTls = url.protocol === 'smtps:';
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : isImplicitTls ? 465 : 587,
    isImplicitTls,
    user: url.username ? decodeURIComponent(url.username) : null,
    password: url.password ? decodeURIComponent(url.password) : null,
  };
}

function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

/** Refuses a value that could start a new header or SMTP command. */
function singleLine(value: string, what: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`The ${what} has a line break`);
  return value;
}

function encodedWord(text: string): string {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

function addressOf(mailbox: string): string {
  const match = /<([^<>]+)>\s*$/.exec(mailbox);
  return (match?.[1] ?? mailbox).trim();
}

/** The message as sent after DATA: headers, a base64 UTF-8 body, lines ending in CRLF. */
export function buildMessage(message: MailMessage, now = new Date()): string {
  const domain = addressOf(message.from).split('@')[1] ?? 'thumbdesk.local';
  const body = Buffer.from(message.text.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
  return [
    `From: ${singleLine(message.from, 'sender')}`,
    `To: ${singleLine(message.to, 'recipient')}`,
    `Subject: ${encodedWord(singleLine(message.subject, 'subject'))}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

/** Reads SMTP replies from a socket: a reply ends at a line "NNN text" (not "NNN-text"). */
class ReplyReader {
  private buffer = '';
  private waiting: { resolve: (reply: { code: number; text: string }) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  attach(socket: net.Socket | tls.TLSSocket): void {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      this.deliver();
    });
    socket.on('error', (error: Error) => this.fail(error));
    socket.on('close', () => this.fail(new Error('The mail server closed the connection')));
  }

  private fail(error: Error): void {
    this.failure ??= error;
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.reject(error);
  }

  private deliver(): void {
    if (!this.waiting) return;
    const lines = this.buffer.split('\r\n');
    for (let i = 0; i < lines.length - 1; i++) {
      const line = lines[i] ?? '';
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        const text = lines.slice(0, i + 1).join('\n');
        this.buffer = lines.slice(i + 1).join('\r\n');
        const waiting = this.waiting;
        this.waiting = null;
        waiting.resolve({ code: Number(line.slice(0, 3)), text });
        return;
      }
    }
  }

  next(): Promise<{ code: number; text: string }> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.deliver();
    });
  }

  /** Stops listening to the plain socket before it is wrapped in TLS. */
  detach(): void {
    this.socket.removeAllListeners('data');
    this.socket.removeAllListeners('error');
    this.socket.removeAllListeners('close');
  }
}

function connect(settings: SmtpSettings): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = settings.isImplicitTls
      ? tls.connect({ host: settings.host, port: settings.port, servername: settings.host }, () => resolve(socket))
      : net.connect({ host: settings.host, port: settings.port }, () => resolve(socket));
    socket.once('error', reject);
  });
}

function upgrade(socket: net.Socket, host: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, servername: host }, () => resolve(secure));
    secure.once('error', reject);
  });
}

/** Sends one message. Throws with the server's reply when it refuses. */
export async function sendMail(settings: SmtpSettings, message: MailMessage): Promise<void> {
  let socket = await connect(settings);
  socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('The mail server did not answer in time')));
  const reader = new ReplyReader(socket);
  const expect = async (codes: number[], what: string) => {
    const reply = await reader.next();
    if (!codes.includes(reply.code)) throw new Error(`The mail server refused ${what}: ${reply.text}`);
    return reply;
  };
  const send = async (line: string, codes: number[], what: string) => {
    socket.write(`${line}\r\n`);
    return expect(codes, what);
  };
  try {
    await expect([220], 'the connection');
    let hello = await send('EHLO thumbdesk', [250], 'EHLO');
    const isSecure = settings.isImplicitTls;
    if (!isSecure) {
      if (/\bSTARTTLS\b/i.test(hello.text)) {
        await send('STARTTLS', [220], 'STARTTLS');
        reader.detach();
        socket = await upgrade(socket as net.Socket, settings.host);
        reader.attach(socket);
        hello = await send('EHLO thumbdesk', [250], 'EHLO');
      } else if (!isLocalHost(settings.host)) {
        throw new Error('The mail server offers no TLS; ThumbDesk sends mail only over TLS');
      }
    }
    if (settings.user) {
      const plain = Buffer.from(`\0${settings.user}\0${settings.password ?? ''}`, 'utf8').toString('base64');
      await send(`AUTH PLAIN ${plain}`, [235], 'the sign-in');
    }
    await send(`MAIL FROM:<${singleLine(addressOf(message.from), 'sender')}>`, [250], 'the sender');
    await send(`RCPT TO:<${singleLine(addressOf(message.to), 'recipient')}>`, [250, 251], 'the recipient');
    await send('DATA', [354], 'DATA');
    // Dot-stuffing: a line starting with "." gets another one (RFC 5321 section 4.5.2).
    const data = buildMessage(message).replace(/(^|\r\n)\./g, '$1..');
    socket.write(`${data}\r\n.\r\n`);
    await expect([250], 'the message');
    socket.write('QUIT\r\n');
  } finally {
    socket.end();
  }
}
