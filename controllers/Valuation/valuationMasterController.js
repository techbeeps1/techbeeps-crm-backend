const mongoose = require("mongoose");
const JobSchedule = require("../../models/jobSchedule");
const Customer = require("../../models/customer");
const Package = require("../../models/PackageModel");
const Notes = require("../../models/job/notes");
const Finance = require("../../models/finance");
const ValuationRooms = require("../../models/Valuation/valuationRoomDetail");
const ServiceType = require("../../models/Valuation/serviceTypeModel");
const { validatePhoneNumber } = require("../../utils/phoneValidator");
const { calculateCommercialTotals, validateCommercialPayload } = require("../../utils/moneyCalculator");
const { executeAcceptance } = require("../../utils/quoteAcceptanceEngine");

class HttpBusinessError extends Error {
  constructor(status, body) {
    super(body?.error || body?.message || 'Valuation error');
    this.status = status;
    this.body = body;
  }
}

exports.valuationMaster = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const {
      customer,
      package,
      load,
      unload,
      knownAddress,
      relocation,
      materials,
      notes,
      offer,
      rooms,
      jobId,
      signWithCustomer,
      sendImmediately,
      services,
      idempotencyKey: bodyIdempotencyKey,
    } = req.body;
    const idempotencyKey = bodyIdempotencyKey || req.headers?.['x-idempotency-key'] || null;

    if (customer) {
      if (customer.mobile && !validatePhoneNumber(customer.mobile)) {
        return res.status(400).json({ error: 'Please enter a valid mobile number (e.g. 06 12345678 or +31 6 12345678).' });
      }
      if (customer.contact && !validatePhoneNumber(customer.contact)) {
        return res.status(400).json({ error: 'Please enter a valid telephone number (e.g. 010 1234567 or +31 10 1234567).' });
      }
    }

    const sanitizeCustomerPayload = (cust, existingCustomer = null) => {
      if (!cust || typeof cust !== 'object') return {};
      const payload = { ...cust };
      delete payload._id;
      delete payload.__v;
      delete payload.createdAt;
      delete payload.updatedAt;
      delete payload.customerIndex;
      delete payload.customerId;
      // A2.1: Never erase existing saved customer addresses with an empty/partial array
      if (Array.isArray(payload.address)) {
        const incomingIds = payload.address.filter(id => id && mongoose.Types.ObjectId.isValid(id)).map(String);
        if (incomingIds.length === 0) {
          delete payload.address;
        } else if (existingCustomer && Array.isArray(existingCustomer.address)) {
          const merged = new Set([...existingCustomer.address.map(String), ...incomingIds]);
          payload.address = Array.from(merged);
        } else {
          payload.address = incomingIds;
        }
      } else {
        delete payload.address;
      }
      if (!payload.typeOfCustomer) {
        payload.typeOfCustomer = payload.companyName ? 'commercial' : 'individual';
      }
      return payload;
    };

    const isSendImmediately = sendImmediately === true || sendImmediately === "true";
    const isSignWithCustomer = signWithCustomer === true || signWithCustomer === "true";

    let jobStatus = "Pending";
    if (isSignWithCustomer) {
      jobStatus = "Processing";
    } else if (isSendImmediately) {
      jobStatus = "Pending";
    } else {
      jobStatus = "Draft";
    }

    // Direct assignment to 'Accepted' is forbidden; quotes start in 'Sent' or 'Draft' and are accepted through executeAcceptance
    const quoteStatus = isSendImmediately ? "Sent" : "Draft";

    let customerExists = null;
    let job = null;
    let finance = null;

    await session.withTransaction(async () => {
      const targetCustomerId = customer?._id || customer?.customerId;
      if (targetCustomerId && mongoose.Types.ObjectId.isValid(targetCustomerId)) {
        customerExists = await Customer.findById(targetCustomerId).session(session);

        if (customerExists) {
          customerExists = await Customer.findByIdAndUpdate(
            customerExists._id,
            { $set: sanitizeCustomerPayload(customer, customerExists) },
            { new: true, session },
          );
        } else if (customer?.email) {
          customerExists = await Customer.findOne({ email: customer.email }).session(session);

          if (!customerExists) {
            const created = await Customer.create([sanitizeCustomerPayload(customer)], { session });
            customerExists = created[0];
          } else {
            customerExists = await Customer.findByIdAndUpdate(
              customerExists._id,
              { $set: sanitizeCustomerPayload(customer, customerExists) },
              { new: true, session },
            );
          }
        }
      } else if (customer?.email) {
        customerExists = await Customer.findOne({ email: customer.email }).session(session);

        if (customerExists) {
          customerExists = await Customer.findByIdAndUpdate(
            customerExists._id,
            { $set: sanitizeCustomerPayload(customer, customerExists) },
            { new: true, session },
          );
        } else {
          const created = await Customer.create([sanitizeCustomerPayload(customer)], { session });
          customerExists = created[0];
        }
      }

      if (!customerExists) {
        if (customer && (customer.firstName || customer.name || customer.email || customer.mobile || customer.phone)) {
          const created = await Customer.create([sanitizeCustomerPayload(customer)], { session });
          customerExists = created[0];
        }
      }

      if (!customerExists && !jobId) {
        throw new HttpBusinessError(400, { error: "A valid customer is required to create a job." });
      }

      if (jobId && mongoose.Types.ObjectId.isValid(jobId)) {
        job = await JobSchedule.findById(jobId).session(session);
        if (!job) {
          if (!customerExists) {
            throw new HttpBusinessError(400, { error: "Customer is required to create a job schedule." });
          }
          const createdJobs = await JobSchedule.create(
            [{ customer: customerExists._id, status: jobStatus, ...(idempotencyKey ? { idempotencyKey } : {}) }],
            { session }
          );
          job = createdJobs[0];
        }
      } else if (idempotencyKey) {
        job = await JobSchedule.findOne({ idempotencyKey }).session(session);
        if (!job) {
          if (!customerExists) {
            throw new HttpBusinessError(400, { error: "Customer is required to create a job schedule." });
          }
          const createdJobs = await JobSchedule.create(
            [{ customer: customerExists._id, status: jobStatus, idempotencyKey }],
            { session }
          );
          job = createdJobs[0];
        }
      } else {
        if (!customerExists) {
          throw new HttpBusinessError(400, { error: "Customer is required to create a job schedule." });
        }
        const createdJobs = await JobSchedule.create(
          [{ customer: customerExists._id, status: jobStatus }],
          { session }
        );
        job = createdJobs[0];
      }

      // 3️⃣ **Check if Package Exists** (optional — skip gracefully if not provided or empty)
      let packageExists = null;
      if (package && mongoose.Types.ObjectId.isValid(package)) {
        packageExists = await Package.findById(package).session(session);
      }
      const resolvedPackageId = packageExists ? packageExists._id : null;

    // EXEC-14 & UM3-132: Server-side selected services reconciliation
    let activeServiceTypeNames = new Set();
    if (Array.isArray(services) && services.length > 0) {
      const validServiceIds = services.filter(s => s && mongoose.Types.ObjectId.isValid(s));
      if (validServiceIds.length > 0) {
        const foundServices = await ServiceType.find({ _id: { $in: validServiceIds } }).select("serviceTypeName serviceName").lean();
        foundServices.forEach(s => {
          if (s.serviceTypeName) activeServiceTypeNames.add(s.serviceTypeName.toLowerCase().trim());
          if (s.serviceName) activeServiceTypeNames.add(s.serviceName.toLowerCase().trim());
        });
      }
      services.forEach(s => {
        if (typeof s === 'string') activeServiceTypeNames.add(s.toLowerCase().trim());
      });
    }

    // UM3-132: Never omit services where the user explicitly provided positive hours, rates, or crew
    if (relocation && typeof relocation === 'object') {
      if (Number(relocation.packing_requiredHours) > 0 || Number(relocation.packing_appliedPrice) > 0 || Number(relocation.packing_requiredPackers) > 0) activeServiceTypeNames.add('packing');
      if (Number(relocation.unpacking_requiredHours) > 0 || Number(relocation.unpacking_appliedPrice) > 0 || Number(relocation.unpacking_requiredPackers) > 0) activeServiceTypeNames.add('unpacking');
      if (Number(relocation.assembling_requiredHours) > 0 || Number(relocation.assembling_appliedPrice) > 0 || Number(relocation.assembling_requiredHandyman) > 0) activeServiceTypeNames.add('assembling');
      if (Number(relocation.disassembling_requiredHours) > 0 || Number(relocation.disassembling_appliedPrice) > 0 || Number(relocation.disassembling_requiredHandyman) > 0) activeServiceTypeNames.add('disassembling');
      if (Number(relocation.movingLift_quantity) > 0 || Number(relocation.movingLift_price) > 0) activeServiceTypeNames.add('movinglift');
      if (Number(relocation.storage_storageVolume) > 0 || Number(relocation.storage_appliedPrice) > 0) activeServiceTypeNames.add('storage');
      if (Number(relocation.insurance_quantity) > 0 || Number(relocation.insurance_price) > 0) activeServiceTypeNames.add('insurance');
      if (Number(relocation.certificate_quantity) > 0 || Number(relocation.certificate_price) > 0) activeServiceTypeNames.add('certificate');
    }

    // 4️⃣ **Handle Offers (Array of Offers)** update or create idempotently
    if (customerExists) {
      const sanitizeOfferPayload = (off) => {
        if (!off || typeof off !== 'object') return {};
        const payload = { ...off };
        if (!payload._id || !mongoose.Types.ObjectId.isValid(payload._id)) {
          delete payload._id;
        }

        // EXEC-14: Filter out unselected services from quote line items
        if (Array.isArray(payload.items) && activeServiceTypeNames.size > 0) {
          payload.items = payload.items.filter(item => {
            const desc = (item?.desc || item?.description || '').toLowerCase();
            if (!activeServiceTypeNames.has('unpacking') && desc.includes('unpacking')) return false;
            if (!activeServiceTypeNames.has('packing') && desc.includes('packing') && !desc.includes('unpacking')) return false;
            if (!activeServiceTypeNames.has('assembling') && (desc.includes('assembly') || desc.includes('assembling')) && !desc.includes('disassembly') && !desc.includes('disassembling')) return false;
            if (!activeServiceTypeNames.has('disassembling') && (desc.includes('disassembly') || desc.includes('disassembling'))) return false;
            if (!activeServiceTypeNames.has('movinglift') && desc.includes('lift')) return false;
            if (!activeServiceTypeNames.has('storage') && desc.includes('storage')) return false;
            if (!activeServiceTypeNames.has('insurance') && desc.includes('insurance')) return false;
            if (!activeServiceTypeNames.has('certificate') && desc.includes('certificate')) return false;
            return true;
          });
        }

        // EXEC-15: Server Authoritative Money Calculation Contract
        if (Array.isArray(payload.items)) {
          const calc = calculateCommercialTotals(payload);
          payload.items = calc.items;
          payload.subTotal = calc.subTotal;
          payload.discount = calc.discount;
          payload.discountedPrice = calc.discountedPrice;
          payload.btw = calc.btw;
          payload.total = calc.total;
          payload.vat = calc.vat;
        }

        return payload;
      };

      const offerValidation = validateCommercialPayload({
        ...(offer || {}),
        settingsOverrides: req.body.settingsOverrides,
        overrideReason: offer?.overrideReason || req.body.overrideReason,
        manualReason: offer?.manualReason || req.body.manualReason,
      });
      if (!offerValidation.valid) {
        throw new HttpBusinessError(400, {
          success: false,
          error: 'VALIDATION_ERROR',
          message: offerValidation.errors[0],
          errors: offerValidation.errors,
        });
      }

      const offerPayload = sanitizeOfferPayload(offer);

      // Attach Engine v3 calculationBasis & marginApproval when pricingJob is provided
      const incomingPricingJob = req.body.pricingJob || offer?.pricingJob || req.body.job?.pricingJob;
      if (incomingPricingJob && typeof incomingPricingJob === 'object') {
        const mergedPricingJob = {
          ...incomingPricingJob,
          ...(req.body.venster ? { venster: req.body.venster } : {}),
          ...(req.body.overnachten ? { overnachten: req.body.overnachten } : {}),
        };
        try {
          const pricingEngine = require("../../services/pricingEngineV3Service");
          const activeSettings = await pricingEngine.resolveSettingsAsync();
          const overrideExVat = offerPayload.vat === 'inclusive'
            ? calculateCommercialTotals(offerPayload).net
            : Math.max(0, Number(offerPayload.subTotal || 0) - Number(offerPayload.discountedPrice || 0));
          const evalResult = pricingEngine.evaluateQuoteBasisAndMargin(mergedPricingJob, overrideExVat, activeSettings);
          offerPayload.calculationBasis = evalResult.calculationBasis;
          offerPayload.marginApproval = evalResult.marginApproval;
          if (job) {
            job.calculationBasis = evalResult.calculationBasis;
          }
        } catch (v3Err) {
          if (v3Err && (v3Err.isValidationError || v3Err.name === 'PricingValidationError')) {
            throw new HttpBusinessError(400, {
              success: false,
              error: v3Err.code || 'VALIDATION_ERROR',
              message: v3Err.message,
              field: v3Err.field,
              probe: v3Err.probe,
            });
          }
          console.warn("[ValuationMaster] Engine v3 basis evaluation skipped:", v3Err.message);
        }
      }

      const validOfferId = offer?._id && mongoose.Types.ObjectId.isValid(offer._id) ? offer._id : null;

      if (validOfferId) {
        const existingQuote = await Finance.findById(validOfferId).session(session);
        if (existingQuote && ['Accepted', 'Superseded'].includes(existingQuote.Status)) {
          throw new HttpBusinessError(409, { error: `Cannot modify quote in ${existingQuote.Status} status.` });
        }
        finance = await Finance.findByIdAndUpdate(
          validOfferId,
          {
            ...offerPayload,
            customer: customerExists._id,
            package: resolvedPackageId,
            Status: quoteStatus,
          },
          { new: true, session },
        );
      } else {
        // Idempotent retry: check if a Finance quote already exists for this job
        finance = await Finance.findOne({ job: job._id }).session(session);
        if (finance) {
          if (['Accepted', 'Superseded'].includes(finance.Status)) {
            throw new HttpBusinessError(409, { error: `Cannot modify quote in ${finance.Status} status.` });
          }
          finance = await Finance.findByIdAndUpdate(
            finance._id,
            {
              ...offerPayload,
              customer: customerExists._id,
              package: resolvedPackageId,
              Status: quoteStatus,
            },
            { new: true, session },
          );
        } else {
          const createdFinance = await Finance.create(
            [{
              ...offerPayload,
              customer: customerExists._id,
              package: resolvedPackageId,
              job: job._id,
              Status: quoteStatus,
            }],
            { session }
          );
          finance = createdFinance[0];
        }
      }
    }

    // 5️⃣ **Check if Notes Exist and Update or Create**
    let freeText;
    const validNotesId = notes?._id && mongoose.Types.ObjectId.isValid(notes._id) ? notes._id : null;
    const sanitizedNotes = { ...notes };
    if (!validNotesId) {
      delete sanitizedNotes._id;
    }

    if (validNotesId) {
      freeText = await Notes.findByIdAndUpdate(validNotesId, sanitizedNotes, { new: true, session });
    } else {
      // Idempotent retry: check if notes already exist for this job
      freeText = await Notes.findOne({ jobId: job._id }).session(session);
      if (freeText) {
        freeText = await Notes.findByIdAndUpdate(freeText._id, sanitizedNotes, { new: true, session });
      } else {
        const createdNotes = await Notes.create([{ ...sanitizedNotes, jobId: job._id }], { session });
        freeText = createdNotes[0];
      }
    }

    // 6️⃣ **Handle Relocation Details (if applicable)**
    let relocationDetails = job.relocation ? job.relocation.toObject ? job.relocation.toObject() : { ...job.relocation } : {};
    relocationDetails = { ...relocationDetails, ...relocation };

    // Task 40: Clamp volume to non-negative to eliminate negative zero ("-0.000") glitches
    if (relocationDetails.totalVolume !== undefined) {
      const vol = Number(relocationDetails.totalVolume) || 0;
      relocationDetails.totalVolume = Math.max(0, vol);
    }
    if (relocationDetails.storage_storageVolume !== undefined) {
      const sVol = Number(relocationDetails.storage_storageVolume) || 0;
      relocationDetails.storage_storageVolume = Math.max(0, sVol);
    }

    // EXEC-14: Zero out unselected services so they contribute zero charges and zero duration
    if (activeServiceTypeNames.size > 0 || (Array.isArray(services) && services.length === 0)) {
      if (!activeServiceTypeNames.has('unpacking')) {
        relocationDetails.unpacking_requiredHours = 0;
        relocationDetails.unpacking_appliedPrice = 0;
        relocationDetails.unpacking_requiredPackers = 0;
      }
      if (!activeServiceTypeNames.has('packing')) {
        relocationDetails.packing_requiredHours = 0;
        relocationDetails.packing_appliedPrice = 0;
        relocationDetails.packing_requiredPackers = 0;
      }
      if (!activeServiceTypeNames.has('assembling')) {
        relocationDetails.assembling_requiredHours = 0;
        relocationDetails.assembling_appliedPrice = 0;
        relocationDetails.assembling_requiredHandyman = 0;
      }
      if (!activeServiceTypeNames.has('disassembling')) {
        relocationDetails.disassembling_requiredHours = 0;
        relocationDetails.disassembling_appliedPrice = 0;
        relocationDetails.disassembling_requiredHandyman = 0;
      }
      if (!activeServiceTypeNames.has('movinglift')) {
        relocationDetails.movingLift_quantity = 0;
        relocationDetails.movingLift_price = 0;
      }
      if (!activeServiceTypeNames.has('storage')) {
        relocationDetails.storage_storageVolume = 0;
        relocationDetails.storage_appliedPrice = 0;
        relocationDetails.storage_additionCharges = 0;
      }
      if (!activeServiceTypeNames.has('insurance')) {
        relocationDetails.insurance_quantity = 0;
        relocationDetails.insurance_price = 0;
      }
      if (!activeServiceTypeNames.has('certificate')) {
        relocationDetails.certificate_quantity = 0;
        relocationDetails.certificate_price = 0;
      }
    }

    // 7️⃣ **Handle Rooms and Materials**
    let valuationRoomsData =
      rooms?.map((room) => ({
        ...room,
        jobId: job._id,
        inventoryItems: Array.isArray(room.inventoryItems)
          ? room.inventoryItems.map((box) => ({
              ...box,
              quantity: Math.max(0, Number(box.quantity) || 0),
              price: Math.max(0, Number(box.price) || 0),
              cubicMeter: Math.max(0, Number(box.cubicMeter) || 0),
            }))
          : [],
        furnitureType: Array.isArray(room.furnitureType)
          ? room.furnitureType.map((f) => ({
              ...f,
              quantity: Math.max(0, Number(f.quantity) || 0),
              cubicMeter: Math.max(0, Number(f.cubicMeter) || 0),
            }))
          : [],
      })) || [];

    let materialData =
      materials?.map((material) => ({
        ...material,
      })) || [];

    // EXEC-14: Standardized Address Schema Normalization
    const normalizeAddress = (addr, existingAddr) => {
      if (!addr && !existingAddr) return undefined;
      const base = existingAddr ? (existingAddr.toObject ? existingAddr.toObject() : existingAddr) : {};
      const src = addr || {};
      return {
        postcode: src.postcode !== undefined ? src.postcode : (base.postcode || ''),
        houseNumber: src.houseNumber !== undefined ? src.houseNumber : (base.houseNumber || ''),
        addition: src.addition !== undefined ? src.addition : (base.addition || ''),
        street: src.street !== undefined ? src.street : (base.street || ''),
        city: src.city !== undefined ? src.city : (base.city || ''),
        country: src.country !== undefined ? src.country : (base.country || 'Netherlands'),
        typeOfProperty: src.typeOfProperty !== undefined ? src.typeOfProperty : (base.typeOfProperty || ''),
        floor: src.floor !== undefined ? String(src.floor) : (base.floor || ''),
        hasElevator: src.hasElevator !== undefined ? Boolean(src.hasElevator) : Boolean(base.hasElevator),
        deliveringBoxes: src.deliveringBoxes !== undefined ? Boolean(src.deliveringBoxes) : Boolean(base.deliveringBoxes),
        placingSigns: src.placingSigns !== undefined ? Boolean(src.placingSigns) : Boolean(base.placingSigns),
        applyForPermit: src.applyForPermit !== undefined ? Boolean(src.applyForPermit) : Boolean(base.applyForPermit),
        distanceToLift: src.distanceToLift !== undefined ? String(src.distanceToLift) : (base.distanceToLift || ''),
        distanceToApartment: src.distanceToApartment !== undefined ? String(src.distanceToApartment) : (base.distanceToApartment || '')
      };
    };

    // 8️⃣ **Update JobSchedule**
    if (customerExists) job.customer = customerExists._id;
    // Only update job status if newly created or currently in Draft/Pending state
    if (!job.status || ['Draft', 'Pending', 'draft', 'pending'].includes(job.status)) {
      job.status = jobStatus;
    }
    job.package = resolvedPackageId || undefined;
    if (load || job.load) job.load = normalizeAddress(load, job.load);
    if (unload || job.unload) job.unload = normalizeAddress(unload, job.unload);
    job.knownAddress = knownAddress ?? job.knownAddress;
    job.relocation = relocationDetails;
    if (Array.isArray(materials)) {
      job.materials = materials
        .filter(m => m && m.material && mongoose.Types.ObjectId.isValid(m.material) && Number(m.quantity) > 0)
        .map(m => ({ material: m.material, quantity: Number(m.quantity) }));
    }
    if (Array.isArray(services)) {
      job.services = services.filter(s => s && mongoose.Types.ObjectId.isValid(s));
    }
    if (finance && finance._id) {
      if (!Array.isArray(job.offer)) {
        job.offer = [finance._id];
      } else if (!job.offer.some((id) => id && id.toString() === finance._id.toString())) {
        job.offer.push(finance._id);
      }
    }

    // 9️⃣ **Save Valuation Rooms**
    await ValuationRooms.deleteMany({ jobId: job._id }, { session });

    if (valuationRoomsData.length) {
      await ValuationRooms.insertMany(valuationRoomsData, { ordered: false, session });
    }

    await job.save({ session });
    }); // End of atomic MongoDB transaction (Customer + Job + Finance + Notes + Rooms)

    // Execute on-site acceptance after main transaction commits if requested
    if (isSignWithCustomer && finance && finance._id) {
      try {
        const acceptanceResult = await executeAcceptance({
          quoteIdOrToken: finance._id,
          acceptancePayload: {
            method: 'ON_SITE_SIGNATURE',
            signature: req.body.signature || req.body.offer?.signature || 'ON_SITE_SIGNATURE',
            version: finance.version || 1,
          },
          staffUser: req.user || { role: 'Staff' },
          clientIp: req.ip || '',
          userAgent: req.get ? req.get('user-agent') : '',
        });
        if (acceptanceResult && acceptanceResult.quote) {
          finance = acceptanceResult.quote;
        }
      } catch (acceptErr) {
        console.error('[valuationMaster] Error executing on-site acceptance:', acceptErr.message);
      }
    }

    return res.status(200).json({
      finance,
      job,
      customer: customerExists,
      message: "Job schedule successfully updated",
    });
  } catch (error) {
    if (error instanceof HttpBusinessError) {
      return res.status(error.status).json(error.body);
    }
    console.error("Error in valuationMaster:", error);

    // duplicate email error
    if (error.code === 11000 && error.keyPattern?.email) {
      return res.status(400).json({
        message: "Customer email already exists",
      });
    }

    return res.status(500).json({
      message: "Something went wrong",
      error: error.message,
    });
  } finally {
    await session.endSession();
  }
};

exports.allValuationsRooms = async (req, res) => {
  try {
    const { jobId } = req.query;
    const filter = jobId ? { jobId } : {}; // If jobId is provided, filter by jobId, else return all rooms
    const rooms = await ValuationRooms.find(filter);
    if (rooms.length === 0) {
      return res.status(404).json({ message: "No rooms found" });
    }
    res.status(200).json(rooms);
  } catch (error) {
    console.error("Error fetching valuation rooms:", error);
    res
      .status(500)
      .json({ message: "Internal Server Error", error: error.message });
  }
};

exports.deleteAllValuationsRooms = async (req, res) => {
  try {
    const result = await ValuationRooms.deleteMany();
    if (result.deletedCount === 0) {
      return res.status(404).json({ message: "No rooms found to delete" });
    }
    res.status(200).json({
      message: `${result.deletedCount} rooms deleted successfully`,
    });
  } catch (error) {
    console.error("Error deleting valuation rooms:", error);
    res
      .status(500)
      .json({ message: "Internal Server Error", error: error.message });
  }
};
