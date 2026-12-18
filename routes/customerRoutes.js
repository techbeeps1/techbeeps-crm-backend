const express = require('express');
const router = express.Router();
const customerController = require('../controllers/customerController');
const authMiddleware = require('../middlewares/authMiddlerware');
const { permissionMiddleware } = require('../middlewares/roleMiddleware');

const requireCustomerAccess = permissionMiddleware('Customer');

router.post('/customeradd', requireCustomerAccess, customerController.customer);
router.get('/customerList', requireCustomerAccess, customerController.customerList);

router.post('/customer/address', requireCustomerAccess, customerController.addAddressToCustomer);
router.post('/update_address', requireCustomerAccess, customerController.updateAddress);
router.post('/delete_address', requireCustomerAccess, customerController.deleteAddress);
router.get('/address/:Id', requireCustomerAccess, customerController.getHeadAddress);

router.post('/customerdetial', requireCustomerAccess, customerController.CustomerDetail)
router.delete('/deleteCustomer/:customerId', requireCustomerAccess, customerController.deleteCustomer);
router.post('/anonymise/:customerId', authMiddleware, requireCustomerAccess, customerController.anonymiseCustomer);
router.put('/editCustomer/:customerId', requireCustomerAccess, customerController.editCustomer);

router.get('/searchedCustomer', requireCustomerAccess, customerController.searchedCustomer);
router.post('/mergeCustomer', requireCustomerAccess, customerController.mergeCustomer);

module.exports = router;
