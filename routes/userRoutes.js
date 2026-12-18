const express = require('express');
const { registerUser, inviteEmployee, resendEmployeeInvite, getInviteStatus, setPasswordFromInvite, loginUser, logoutUser, getSession, setupTwoFactor, verifySetupTwoFactor, disableTwoFactor, verifyLoginTwoFactor, ProfileUser, Allusers, Allemployees, DeleteUser, ResetPassword, UpdateDetails, MakeAdmin } = require('../controllers/userController');
const authMiddleware = require('../middlewares/authMiddlerware');
const { optionalAuthMiddleware } = require('../middlewares/authMiddlerware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { permissionMiddleware } = roleMiddleware;
const { authLimiter } = require('../middlewares/rateLimiter');

const router = express.Router();

router.post('/register', authLimiter, optionalAuthMiddleware, registerUser);
router.post('/invite', authMiddleware, permissionMiddleware('HRM'), inviteEmployee);
router.post('/resend-invite/:id', authMiddleware, permissionMiddleware('HRM'), resendEmployeeInvite);
router.get('/invite-status', authLimiter, getInviteStatus);
router.post('/set-password', authLimiter, setPasswordFromInvite);
router.post('/login', authLimiter, loginUser);
router.post('/2fa/verify-login', authLimiter, verifyLoginTwoFactor);
router.post('/2fa/setup', authMiddleware, setupTwoFactor);
router.post('/2fa/verify-setup', authMiddleware, verifySetupTwoFactor);
router.post('/2fa/disable', authMiddleware, disableTwoFactor);
router.post('/logout', logoutUser);
router.get('/session', authMiddleware, getSession);
router.get('/profile', authMiddleware, ProfileUser);
router.get('/all', authMiddleware, Allusers);
router.get('/employees/:date', authMiddleware, Allemployees);
router.post('/deleteuser', authMiddleware, roleMiddleware('Admin'), DeleteUser);
router.post('/reset_password', authLimiter, ResetPassword);
router.post('/update', authMiddleware, UpdateDetails);
router.post('/assign_admin', authMiddleware, roleMiddleware('Admin'), MakeAdmin);

module.exports = router;
