const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/user');
const ChatMessage = require('../models/chatMessageModel');

const ONLINE_WINDOW_MS = 90 * 1000;

function getUserIdFromReq(req) {
  const u = req?.user?.user || req?.user || {};
  const raw = u.id || u.userId || u._id || null;
  return raw && mongoose.Types.ObjectId.isValid(raw) ? String(raw) : null;
}

exports.getPeople = async (req, res) => {
  try {
    const currentUserId = getUserIdFromReq(req);
    if (currentUserId) {
      await User.findByIdAndUpdate(currentUserId, { lastActiveAt: new Date() }).catch(() => {});
    }

    const users = await User.find({
      isActive: { $ne: false },
      isRestricted: { $ne: true },
    })
      .select('_id username email role lastActiveAt')
      .lean();

    const now = Date.now();
    const result = users.map((u) => {
      const lastActiveMs = u.lastActiveAt ? new Date(u.lastActiveAt).getTime() : 0;
      const isOnline = Boolean(lastActiveMs && now - lastActiveMs <= ONLINE_WINDOW_MS);
      return {
        _id: String(u._id),
        userId: String(u._id),
        username: u.username || u.email || 'Staff',
        email: u.email,
        role: u.role,
        lastActiveAt: u.lastActiveAt || null,
        isOnline,
      };
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error('[chatHttpController.getPeople]', err);
    return res.status(500).json({ message: 'Failed to load chat contacts' });
  }
};

exports.pingPresence = async (req, res) => {
  try {
    const currentUserId = getUserIdFromReq(req);
    if (!currentUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const now = new Date();
    await User.findByIdAndUpdate(currentUserId, { lastActiveAt: now }).catch(() => {});

    const cutoff = new Date(now.getTime() - ONLINE_WINDOW_MS);
    const activeUsers = await User.find({
      isActive: { $ne: false },
      isRestricted: { $ne: true },
      lastActiveAt: { $gte: cutoff },
    })
      .select('_id username')
      .lean();

    const onlineUsers = activeUsers.map((u) => ({
      userId: String(u._id),
      username: u.username || 'User',
    }));

    return res.status(200).json({ ok: true, onlineUsers });
  } catch (err) {
    console.error('[chatHttpController.pingPresence]', err);
    return res.status(500).json({ message: 'Failed to update presence' });
  }
};

exports.getMessages = async (req, res) => {
  try {
    const ourUserId = getUserIdFromReq(req);
    const { userId } = req.params;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }

    const messages = await ChatMessage.find({
      sender: { $in: [userId, ourUserId] },
      recipient: { $in: [userId, ourUserId] },
    })
      .sort({ createdAt: 1 })
      .lean();

    return res.status(200).json(messages);
  } catch (err) {
    console.error('[chatHttpController.getMessages]', err);
    return res.status(500).json({ message: 'Failed to fetch messages' });
  }
};

exports.sendMessage = async (req, res) => {
  try {
    const ourUserId = getUserIdFromReq(req);
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const recipient = req.body?.recipient;
    const text = req.body?.text !== undefined ? String(req.body.text) : '';
    const file = req.body?.file || null;

    if (!recipient || !mongoose.Types.ObjectId.isValid(recipient)) {
      return res.status(400).json({ message: 'Valid recipient is required' });
    }
    if (!text.trim() && !file) {
      return res.status(400).json({ message: 'Message text or attachment is required' });
    }

    let filename = null;
    if (file && file.name && file.data) {
      try {
        const parts = String(file.name).split('.');
        const ext = parts.length > 1 ? parts[parts.length - 1] : 'bin';
        filename = `${Date.now()}.${ext}`;
        const uploadDir = path.join(__dirname, '..', 'chat_backend', 'uploads');
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }
        const rawBase64 = String(file.data).includes(',')
          ? String(file.data).split(',')[1]
          : String(file.data);
        fs.writeFileSync(path.join(uploadDir, filename), Buffer.from(rawBase64, 'base64'));
      } catch (fileErr) {
        console.warn('[chatHttpController.sendMessage] File write skipped:', fileErr.message);
        filename = file.name;
      }
    }

    const created = await ChatMessage.create({
      sender: ourUserId,
      recipient,
      text: text.trim() || text,
      file: filename,
      read: false,
    });

    await User.findByIdAndUpdate(ourUserId, { lastActiveAt: new Date() }).catch(() => {});

    return res.status(201).json(created);
  } catch (err) {
    console.error('[chatHttpController.sendMessage]', err);
    return res.status(500).json({ message: 'Failed to send message' });
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const ourUserId = getUserIdFromReq(req);
    const { messageId } = req.params;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!messageId || !mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ message: 'Invalid message id' });
    }

    const updated = await ChatMessage.findOneAndUpdate(
      { _id: messageId, recipient: ourUserId },
      { read: true },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ message: 'Message not found or not authorized' });
    }
    return res.status(200).json({ message: 'Message marked as read' });
  } catch (err) {
    console.error('[chatHttpController.markAsRead]', err);
    return res.status(500).json({ message: 'Failed to mark message as read' });
  }
};
