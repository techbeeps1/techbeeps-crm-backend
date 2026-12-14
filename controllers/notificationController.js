const mongoose = require('mongoose');
const Notification = require('../models/notificationModel');
const ChatMessage = require('../models/chatMessageModel');

function getUserIdFromReq(req) {
  const u = req?.user?.user || req?.user || {};
  const raw = u.id || u.userId || u._id || null;
  return raw && mongoose.Types.ObjectId.isValid(raw) ? String(raw) : null;
}

exports.getNotifications = async (req, res) => {
  try {
    const userId = getUserIdFromReq(req);
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const [eventNotifications, unreadMessages] = await Promise.all([
      Notification.find({ recipient: userId, read: false })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      ChatMessage.find({ recipient: userId, read: false })
        .populate('sender', 'username email')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    const mappedEvents = eventNotifications.map((n) => ({
      _id: String(n._id),
      kind: n.kind || 'system',
      title: n.title,
      text: n.message || n.title,
      message: n.message || n.title,
      sender: {
        _id: String(n.actorId || n.entityId || n._id),
        username: n.actorName || n.title,
      },
      actorName: n.actorName || 'System',
      link: n.link || '/',
      entityType: n.entityType || '',
      entityId: n.entityId ? String(n.entityId) : null,
      read: Boolean(n.read),
      createdAt: n.createdAt,
    }));

    const mappedMessages = unreadMessages.map((m) => {
      const senderId = m.sender?._id ? String(m.sender._id) : m.sender ? String(m.sender) : '';
      const senderName = m.sender?.username || 'Team Member';
      const bodyText = m.text || (m.file ? `Attachment: ${m.file}` : 'New message');
      return {
        _id: String(m._id),
        kind: 'chat',
        title: `Message from ${senderName}`,
        text: bodyText,
        message: bodyText,
        sender: {
          _id: senderId,
          username: senderName,
        },
        actorName: senderName,
        link: senderId ? `/communication?chat=true&sender=${senderId}` : '/communication?chat=true',
        entityType: 'Message',
        entityId: String(m._id),
        read: Boolean(m.read),
        createdAt: m.createdAt,
      };
    });

    const unified = [...mappedEvents, ...mappedMessages].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return res.status(200).json(unified);
  } catch (err) {
    console.error('[notificationController.getNotifications]', err);
    return res.status(500).json({ message: 'Failed to load notifications' });
  }
};

exports.markNotificationRead = async (req, res) => {
  try {
    const userId = getUserIdFromReq(req);
    const id = req.params.id || req.params.messageId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid notification id' });
    }

    const [updatedNotif, updatedMsg] = await Promise.all([
      Notification.findOneAndUpdate(
        { _id: id, recipient: userId },
        { read: true },
        { new: true }
      ),
      ChatMessage.findOneAndUpdate(
        { _id: id, recipient: userId },
        { read: true },
        { new: true }
      ),
    ]);

    if (!updatedNotif && !updatedMsg) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    return res.status(200).json({ success: true, message: 'Marked as read' });
  } catch (err) {
    console.error('[notificationController.markNotificationRead]', err);
    return res.status(500).json({ message: 'Failed to update notification' });
  }
};

exports.markAllNotificationsRead = async (req, res) => {
  try {
    const userId = getUserIdFromReq(req);
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    await Promise.all([
      Notification.updateMany({ recipient: userId, read: false }, { read: true }),
      ChatMessage.updateMany({ recipient: userId, read: false }, { read: true }),
    ]);

    return res.status(200).json({ success: true, message: 'All notifications marked as read' });
  } catch (err) {
    console.error('[notificationController.markAllNotificationsRead]', err);
    return res.status(500).json({ message: 'Failed to mark all as read' });
  }
};
