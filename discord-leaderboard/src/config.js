// Settings in config.json and the link that adds the bot to a server.
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';

export const DEFAULTS = {
  token: '',
  guildId: '',
  channelName: '🏆-leaderboard',
  roleName: '🏆 Top 3',
  announceChannelId: '',
  announceTop3Entry: false,
  ignoredChannelIds: [],
};

export const PERMISSIONS = new PermissionsBitField([
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.PinMessages,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
]).bitfield;

/** The bot's id is the first part of its token (base64). */
export function appIdFromToken(token) {
  const id = Buffer.from(String(token ?? '').split('.')[0], 'base64').toString('utf8');
  return /^\d{17,20}$/.test(id) ? id : null;
}

export const inviteLink = (appId) =>
  `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot+applications.commands&permissions=${PERMISSIONS}`;
