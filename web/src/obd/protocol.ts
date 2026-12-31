import { app } from '../app/state';
import { fastQuery, matchReply, parseFrames as parse } from '../core/isotp';
import { sendCommand } from './transport';

export const parseFrames = (text: string) => parse(text, app.protocol);

/** Питає блок і повертає байти даних або `null`, якщо він коду не знає. */
export async function askPid(pid: string, ms?: number): Promise<number[] | null> {
  return matchReply(pid, parseFrames(await sendCommand(fastQuery(pid), ms)));
}
