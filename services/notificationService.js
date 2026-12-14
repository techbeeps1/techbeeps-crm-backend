const mongoose = require('mongoose');
const Notification = require('../models/notificationModel');
const User = require('../models/user');

function getActorFromReq(req) {
  const u = req?.user?.user || req?.user || {};
  const id = u.id || u.userId || u._id || null;
  const name = u.username || u.name || 'System';
  return {
    id: id && mongoose.Types.ObjectId.isValid(id) ? String(id) : null,
    name: String(name || 'System'),
  };
}

/**
 * Finds active, non-restricted users whose role is Admin or who hold `moduleName` in `access`.
 */
async function findUsersForModule(moduleName) {
  const query = {
    isActive: { $ne: false },
    isRestricted: { $ne: true },
    $or: [
      { role: /^admin$/i },
      { role: /^superadmin$/i },
      ...(moduleName ? [{ access: moduleName }] : []),
    ],
  };
  return User.find(query).select('_id').lean();
}

/**
 * Inserts one unread Notification per distinct recipient (excluding the actor when provided).
 */
async function createNotifications({
  recipientIds = [],
  excludeUserId = null,
  kind,
  title,
  message = '',
  link = '',
  entityType = '',
  entityId = null,
  actorId = null,
  actorName = 'System',
}) {
  if (!kind || !title) return [];
  const uniqueIds = Array.from(
    new Set(
      (recipientIds || [])
        .map((id) => (id ? String(id) : ''))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  ).filter((id) => !excludeUserId || id !== String(excludeUserId));

  if (uniqueIds.length === 0) return [];

  const validEntityId =
    entityId && mongoose.Types.ObjectId.isValid(entityId) ? entityId : null;
  const validActorId =
    actorId && mongoose.Types.ObjectId.isValid(actorId) ? actorId : null;

  const docs = uniqueIds.map((recipient) => ({
    recipient,
    kind,
    title: String(title).trim(),
    message: String(message || '').trim(),
    link: String(link || '').trim(),
    entityType: String(entityType || '').trim(),
    entityId: validEntityId,
    actorId: validActorId,
    actorName: String(actorName || 'System').trim(),
    read: false,
  }));

  return Notification.insertMany(docs, { ordered: false });
}

async function notifyOnLeadCreated(lead, req = null) {
  try {
    if (!lead || !lead._id) return;
    const actor = getActorFromReq(req);
    const targets = await findUsersForModule('Leads');
    const leadName = `${lead.firstName || ''} ${lead.lastName || ''}`.trim() || lead.email || 'New Lead';
    const ref = lead.leadIndex ? `#${lead.leadIndex} ` : '';
    await createNotifications({
      recipientIds: targets.map((u) => u._id),
      kind: 'lead',
      title: `New Lead: ${ref}${leadName}`,
      message: `${lead.city ? `${lead.city} • ` : ''}${lead.email || lead.contact || 'Inquiry received'}`,
      link: `/leads/${lead._id}`,
      entityType: 'Lead',
      entityId: lead._id,
      actorId: actor.id,
      actorName: actor.name,
    });
  } catch (err) {
    console.warn('[Notification] Failed on lead created:', err.message);
  }
}

async function notifyOnTaskCreated(task, req = null) {
  try {
    if (!task || !task._id) return;
    const actor = getActorFromReq(req);
    const admins = await findUsersForModule(null);
    const assignedIds = [
      ...(Array.isArray(task.teamMembers) ? task.teamMembers : []),
      ...(Array.isArray(task.directMembers) ? task.directMembers : []),
    ];
    const allRecipientIds = [...assignedIds, ...admins.map((u) => u._id)];

    const dateLabel = task.scheduledFor
      ? new Date(task.scheduledFor).toLocaleDateString('en-GB')
      : '';
    await createNotifications({
      recipientIds: allRecipientIds,
      kind: 'task',
      title: `New Task: ${task.title || 'Assigned Task'}`,
      message: [task.priority ? `Priority: ${task.priority}` : '', dateLabel ? `Due: ${dateLabel}` : '']
        .filter(Boolean)
        .join(' • ') || 'A new task has been scheduled',
      link: '/tasks',
      entityType: 'Task',
      entityId: task._id,
      actorId: actor.id,
      actorName: actor.name,
    });
  } catch (err) {
    console.warn('[Notification] Failed on task created:', err.message);
  }
}

async function notifyOnInvoiceCreated(invoice, req = null) {
  try {
    if (!invoice || !invoice._id) return;
    const actor = getActorFromReq(req);
    const targets = await findUsersForModule('Finance');
    const invoiceNum = invoice.index || invoice.Status || 'Draft';
    const total = invoice.total !== undefined && invoice.total !== null ? `€${Number(invoice.total).toFixed(2)}` : '';
    await createNotifications({
      recipientIds: targets.map((u) => u._id),
      kind: 'invoice',
      title: `New Invoice: ${invoiceNum}`,
      message: [invoice.Status ? `Status: ${invoice.Status}` : '', total ? `Total: ${total}` : '']
        .filter(Boolean)
        .join(' • ') || 'A new invoice has been created',
      link: `/invoice-detail/${invoice._id}`,
      entityType: 'Invoice',
      entityId: invoice._id,
      actorId: actor.id,
      actorName: actor.name,
    });
  } catch (err) {
    console.warn('[Notification] Failed on invoice created:', err.message);
  }
}

module.exports = {
  createNotifications,
  notifyOnLeadCreated,
  notifyOnTaskCreated,
  notifyOnInvoiceCreated,
};
