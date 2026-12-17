const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Message = require('./models/Message');
const ws = require('ws');
const fs = require('fs');
const url = require('url');


dotenv.config();

const mongoUrl = process.env.MONGO_URI
// const mongoUrl = "mongodb://127.0.0.1:27017/userDB"
if (!mongoUrl) {
  console.log("MONGO_URL environment variable is not set")
  console.error("MONGO_URL environment variable is not set");
  process.exit(1); // Exit the process if the MONGO_URL is not set
}

mongoose.set('strictQuery', false);

const dns = require('dns');

dns.setServers([
  '8.8.8.8',
  '8.8.4.4'
]);
async function connectToDatabase() {
  try {
    await mongoose.connect(mongoUrl, {
      // useNewUrlParser: true,
      // useUnifiedTopology: true,
      retryWrites: true,
      serverSelectionTimeoutMS: 10000, // Increase timeout for server selection
      socketTimeoutMS: 45000, // Increase socket timeout
    });
    console.log("chat backend start");
  } catch (err) {
    console.error("Failed to connect to chat backend", err);
  }
}

connectToDatabase();
const jwtSecret = process.env.JWT_SECRET;
const bcryptSalt = bcrypt.genSaltSync(10);

const { errorMiddleware, responseErrorSanitizerMiddleware } = require('../middlewares/errorMiddleware');
const app = express();
app.use('/uploads', express.static(__dirname + '/uploads'));
app.use(express.json());
app.use(cookieParser());
app.use(responseErrorSanitizerMiddleware);

// Database connection middleware for serverless environments (Vercel)
app.use(async (req, res, next) => {
  if (req.method === 'OPTIONS' || req.path === '/chatBackend/test') {
    return next();
  }
  try {
    if (mongoose.connection.readyState !== 1) {
      await connectToDatabase();
    }
    next();
  } catch (err) {
    return res.status(500).json({ message: 'Database connection error' });
  }
});

// Configure CORS
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'https://universal-movers-front.vercel.app',
  'https://universal-movers-front-3wr2.vercel.app',

];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  const isAllowed = !origin ||
    allowedOrigins.includes(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    (origin && /\.vercel\.app$/.test(new URL(origin).hostname));
  if (isAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Correlation-ID');
  res.setHeader('Access-Control-Expose-Headers', 'X-Correlation-ID');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

const ONLINE_WINDOW_MS = 90 * 1000;

function extractNormalizedUserId(decoded) {
  if (!decoded || typeof decoded !== 'object') return null;
  const inner = decoded.user && typeof decoded.user === 'object' ? decoded.user : {};
  const raw = inner.id || inner.userId || inner._id || decoded.userId || decoded.id || decoded._id || null;
  return raw ? String(raw) : null;
}

async function getUserDataFromtoken(req) {
  return new Promise((resolve, reject) => {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.split(' ')[1];
      if (bearer && bearer !== 'null' && bearer !== 'undefined') {
        token = bearer;
      }
    }
    if (!token && req.cookies) {
      const cookieTok = req.cookies.crm_token || req.cookies.token;
      if (cookieTok && cookieTok !== 'null' && cookieTok !== 'undefined') {
        token = cookieTok;
      }
    }
    if (!token) {
      reject(new Error('No token provided'));
      return;
    }
    jwt.verify(token, jwtSecret, {}, (err, userData) => {
      if (err) {
        reject(new Error('Token verification failed'));
      } else {
        const userId = extractNormalizedUserId(userData);
        resolve({ ...userData, userId });
      }
    });
  });
}

app.get('/chatBackend/test', (req, res) => {
  res.json('test ok on vercel');
});

app.get('/chatBackend/messages/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const userData = await getUserDataFromtoken(req);
    const ourUserId = userData.userId;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const messages = await Message.find({
      sender: { $in: [userId, ourUserId] },
      recipient: { $in: [userId, ourUserId] }
    }).sort({ createdAt: 1 });
    res.json(messages);
  } catch (error) {
    res.status(401).json({ message: error.message });
  }
});

app.post('/chatBackend/messages', async (req, res) => {
  try {
    const userData = await getUserDataFromtoken(req);
    const ourUserId = userData.userId;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const { recipient, text = '', file = null } = req.body || {};
    if (!recipient || !mongoose.Types.ObjectId.isValid(recipient)) {
      return res.status(400).json({ message: 'Valid recipient is required' });
    }
    if (!String(text).trim() && !file) {
      return res.status(400).json({ message: 'Message text or file is required' });
    }

    let filename = null;
    if (file && file.name && file.data) {
      try {
        const parts = String(file.name).split('.');
        const ext = parts.length > 1 ? parts[parts.length - 1] : 'bin';
        filename = Date.now() + '.' + ext;
        const uploadDir = __dirname + '/uploads';
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }
        const bufferData = Buffer.from(String(file.data).split(',')[1] || String(file.data), 'base64');
        fs.writeFileSync(uploadDir + '/' + filename, bufferData);
      } catch (fileErr) {
        filename = file.name;
      }
    }

    const newMessage = await Message.create({
      sender: ourUserId,
      recipient,
      text: String(text),
      file: filename,
      read: false,
    });

    await User.findByIdAndUpdate(ourUserId, { lastActiveAt: new Date() }).catch(() => {});
    return res.status(201).json(newMessage);
  } catch (error) {
    const statusCode = /token/i.test(error.message) ? 401 : 500;
    return res.status(statusCode).json({ message: error.message });
  }
});

app.post('/chatBackend/ping', async (req, res) => {
  try {
    const userData = await getUserDataFromtoken(req);
    const ourUserId = userData.userId;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const now = new Date();
    await User.findByIdAndUpdate(ourUserId, { lastActiveAt: now }).catch(() => {});
    const cutoff = new Date(now.getTime() - ONLINE_WINDOW_MS);
    const activeUsers = await User.find({
      isActive: { $ne: false },
      isRestricted: { $ne: true },
      lastActiveAt: { $gte: cutoff },
    }).select('_id username').lean();

    return res.json({
      ok: true,
      onlineUsers: activeUsers.map((u) => ({ userId: String(u._id), username: u.username || 'User' })),
    });
  } catch (error) {
    return res.status(401).json({ message: error.message });
  }
});

app.get('/chatBackend/people', async (req, res) => {
  try {
    try {
      const userData = await getUserDataFromtoken(req);
      if (userData?.userId) {
        await User.findByIdAndUpdate(userData.userId, { lastActiveAt: new Date() }).catch(() => {});
      }
    } catch (_) {
      // allow unauthenticated fallback list if called without cookie
    }
    const users = await User.find(
      { isActive: { $ne: false }, isRestricted: { $ne: true } },
      { _id: 1, username: 1, email: 1, role: 1, lastActiveAt: 1 }
    ).lean();
    const now = Date.now();
    res.json(
      users.map((u) => {
        const lastActiveMs = u.lastActiveAt ? new Date(u.lastActiveAt).getTime() : 0;
        return {
          _id: String(u._id),
          userId: String(u._id),
          username: u.username || u.email || 'Staff',
          email: u.email,
          role: u.role,
          lastActiveAt: u.lastActiveAt || null,
          isOnline: Boolean(lastActiveMs && now - lastActiveMs <= ONLINE_WINDOW_MS),
        };
      })
    );
  } catch (error) {
    console.error('Error fetching chat people:', error);
    res.status(500).json({ message: 'Failed to fetch chat contacts' });
  }
});

app.post('/chatBackend/manually_message', async (req, res) => {
  try {
    let senderId = req.body?.sender;
    try {
      const userData = await getUserDataFromtoken(req);
      if (userData?.userId) senderId = userData.userId;
    } catch (_) {}
    const messageData = { ...req.body, ...(senderId ? { sender: senderId } : {}) };
    const newMessage = new Message(messageData);
    await newMessage.save();
    res.status(201).json(newMessage);
  } catch (error) {
    console.error('Error saving manual chat message:', error);
    res.status(500).json({ error: 'Failed to send chat message' });
  }
});

// --------------------------------------------------------unread message api  ------------------

app.get('/chatBackend/notifications', async (req, res) => {
  try {
    const userData = await getUserDataFromtoken(req);
    const ourUserId = userData.userId;
    if (!ourUserId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const unreadMessages = await Message.find({ recipient: ourUserId, read: false })
      .populate('sender', 'username')
      .sort({ createdAt: -1 })
      .lean();

    let systemNotifications = [];
    if (mongoose.Types.ObjectId.isValid(ourUserId) && mongoose.connection?.db) {
      try {
        systemNotifications = await mongoose.connection
          .collection('notifications')
          .find({ recipient: new mongoose.Types.ObjectId(ourUserId), read: false })
          .sort({ createdAt: -1 })
          .limit(50)
          .toArray();
      } catch (_) {}
    }

    const mappedEvents = systemNotifications.map((n) => ({
      _id: String(n._id),
      kind: n.kind || 'system',
      title: n.title,
      text: n.message || n.title,
      message: n.message || n.title,
      sender: { _id: String(n.actorId || n.entityId || n._id), username: n.actorName || n.title },
      actorName: n.actorName || 'System',
      link: n.link || '/',
      read: Boolean(n.read),
      createdAt: n.createdAt,
    }));

    const mappedChat = unreadMessages.map((m) => {
      const sId = m.sender?._id ? String(m.sender._id) : m.sender ? String(m.sender) : '';
      const sName = m.sender?.username || 'Team Member';
      return {
        _id: String(m._id),
        kind: 'chat',
        title: `Message from ${sName}`,
        text: m.text || (m.file ? `Attachment: ${m.file}` : 'New message'),
        message: m.text || (m.file ? `Attachment: ${m.file}` : 'New message'),
        sender: { _id: sId, username: sName },
        actorName: sName,
        link: sId ? `/communication?chat=true&sender=${sId}` : '/communication?chat=true',
        read: Boolean(m.read),
        createdAt: m.createdAt,
      };
    });

    const unified = [...mappedEvents, ...mappedChat].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    res.json(unified);
  } catch (error) {
    const statusCode = /token/i.test(error.message) ? 401 : 500;
    res.status(statusCode).json({ message: error.message });
  }
});

// --------------------------------------------------------mark as read api  ------------------

app.put('/chatBackend/messages/:messageId/markAsRead', async (req, res) => {
  try {
    const { messageId } = req.params;
    const userData = await getUserDataFromtoken(req);
    const ourUserId = userData.userId;
    const message = await Message.findOneAndUpdate(
      { _id: messageId, recipient: ourUserId },
      { read: true },
      { new: true }
    );
    let notifUpdated = null;
    if (!message && mongoose.Types.ObjectId.isValid(messageId) && mongoose.Types.ObjectId.isValid(ourUserId) && mongoose.connection?.db) {
      notifUpdated = await mongoose.connection
        .collection('notifications')
        .findOneAndUpdate(
          { _id: new mongoose.Types.ObjectId(messageId), recipient: new mongoose.Types.ObjectId(ourUserId) },
          { $set: { read: true } }
        );
    }
    if (!message && !notifUpdated?.value && !notifUpdated) {
      return res.status(404).json({ message: 'Message not found or you are not authorized' });
    }
    res.json({ message: 'Message marked as read' });
  } catch (error) {
    const statusCode = /token/i.test(error.message) ? 401 : 500;
    res.status(statusCode).json({ message: error.message });
  }
});

app.get('/chatBackend/profile', async (req, res) => {
  try {
    const userData = await getUserDataFromtoken(req);
    const user = await User.findById(userData.userId).select("-password"); // Use findById to get user by userId
    if (!user) {
      return res.status(404).json({ msg: 'User not found' }); // Use 404 for not found
    }
    const userObj = user.toObject ? user.toObject() : { ...(user._doc || user) };
    delete userObj.password;
    return res.status(200).json(userObj);
  } catch (error) {
    if (error.message === 'No token provided') {
      return res.status(401).json({ error: 'No token provided' });
    }
    return res.status(403).json({ error: error.message });
  }
});

app.post('/chatBackend/login', async (req, res) => {
  const { username, password } = req.body;
  const foundUser = await User.findOne({ username });
  if (foundUser) {
    const passOk = bcrypt.compareSync(password, foundUser.password);
    if (passOk) {
      jwt.sign({ userId: foundUser._id, username }, jwtSecret, {}, (err, token) => {
        if (err) {
          return res.status(500).json({ error: 'Failed to generate token' });
        }
        res.json({
          id: foundUser._id,
          token: token,
        });
      });
    } else {
      res.status(401).json({ error: 'Invalid password' });
    }
  } else {
    res.status(404).json({ error: 'User not found' });
  }
});

app.post('/chatBackend/logout', (req, res) => {
  res.cookie('token', '', { secure: true }).json('ok');
});

app.post('/chatBackend/register', async (req, res) => {
  const { username, password } = req.body;
  try {
    const hashedPassword = bcrypt.hashSync(password, bcryptSalt);
    const createdUser = await User.create({
      username: username,
      password: hashedPassword,
    });
    jwt.sign({ userId: createdUser._id, username }, jwtSecret, {}, (err, token) => {
      if (err) throw err;
      res.cookie('token', token, { secure: true }).status(201).json({
        id: createdUser._id,
        token: token,
      });
    });
  } catch (err) {
    if (err) throw err;
    res.status(500).json('error');
  }
});

app.use(errorMiddleware);



async function startServer() {
  try {
    await connectToDatabase();

    const server = app.listen(4040, () => {
      console.log("Server running on port 4040 🚀");
    });

    //   const wss = new ws.WebSocketServer({ server });

    //   wss.on('connection', (connection, req) => {
    // tumhara websocket code same rahega
    //   });
    const wss = new ws.WebSocketServer({ server });

    function notifyAboutOnlinePeople() {
      const onlineList = [...wss.clients]
        .filter(c => c.readyState === ws.OPEN && c.userId)
        .map(c => ({ userId: c.userId, username: c.username || 'User' }));

      [...wss.clients].forEach(client => {
        if (client.readyState === ws.OPEN) {
          client.send(JSON.stringify({
            online: onlineList,
          }));
        }
      });
    }

    function heartbeat() {
      this.isAlive = true;
    }

    const heartbeatInterval = setInterval(() => {
      wss.clients.forEach((client) => {
        if (client.isAlive === false) {
          client.terminate();
          notifyAboutOnlinePeople();
          return;
        }
        client.isAlive = false;
        client.ping();
      });
    }, 30000);

    wss.on('close', () => {
      clearInterval(heartbeatInterval);
    });

    wss.on('connection', (connection, req) => {
      connection.isAlive = true;
      connection.on('pong', heartbeat);

      connection.on('close', () => {
        notifyAboutOnlinePeople();
      });

      const authenticateWsConnection = (token) => {
        if (!token) return;
        jwt.verify(token, jwtSecret, {}, async (err, userData) => {
          if (err) {
            console.error('WS JWT verification error:', err.message);
            return;
          }
          const userId = userData.userId || userData.id || userData.user?.id || userData.user?.userId;
          let username = userData.username || userData.name || userData.user?.username || userData.user?.name;

          if (!username && userId) {
            try {
              const foundDoc = await User.findById(userId);
              if (foundDoc) username = foundDoc.username;
            } catch (e) {
              console.error('Error finding user in WS auth:', e.message);
            }
          }

          connection.userId = userId ? userId.toString() : undefined;
          connection.username = username || 'User';

          // Notify all clients now that this user has successfully connected & authenticated
          notifyAboutOnlinePeople();
        });
      };

      // URL ?token= authentication removed (X-02): WebSocket auth must use the initial { type: 'auth', token } message payload.

      connection.on('message', async (message) => {
        try {
          const messageData = JSON.parse(message.toString());

          // Safe message-based WebSocket authentication (no token exposed in URL)
          if (messageData.type === 'auth' && messageData.token) {
            authenticateWsConnection(messageData.token);
            return;
          }

          if (messageData.type === 'getOnline') {
            const onlineList = [...wss.clients]
              .filter(c => c.readyState === ws.OPEN && c.userId)
              .map(c => ({ userId: c.userId, username: c.username || 'User' }));
            connection.send(JSON.stringify({
              online: onlineList,
            }));
            return;
          }

          const { recipient, text, file, sender } = messageData;
          let filename = null;
          if (file) {
            console.log('size', file.data?.length);
            const parts = file.name.split('.');
            const ext = parts[parts.length - 1];
            filename = Date.now() + '.' + ext;
            const path = __dirname + '/uploads/' + filename;
            const bufferData = Buffer.from(file.data.split(',')[1], 'base64');
            fs.writeFile(path, bufferData, () => {
              console.log('file saved:' + path);
            });
          }

          if (recipient && (text || file)) {
            const messageDoc = await Message.create({
              sender: sender,
              recipient,
              text,
              file: file ? filename : null,
            });

            [...wss.clients]
              .filter(c => c.userId === recipient && c.readyState === ws.OPEN)
              .forEach(c => c.send(JSON.stringify({
                text,
                sender,
                recipient,
                file: file ? filename : null,
                _id: messageDoc._id,
              })));
          }
        } catch (err) {
          console.error('Error handling WS message:', err);
        }
      });

      // Also notify immediately in case existing clients are already online
      notifyAboutOnlinePeople();
    });


  } catch (err) {
    console.error("Server startup failed:", err);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;

