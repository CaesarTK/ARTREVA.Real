const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const ledgerStore = require('../utils/ledgerStore');

const POLICY_VERSION = '2026-04-v1';

const EXTERNAL_COMM_REMINDER =
  'Stay Protected on Artreva.\n\nFor your safety, keep all artwork discussions, agreements and payments on Artreva. Moving transactions or important agreements outside the platform may remove your access to Artreva\'s payment protection and dispute-resolution processes.';

const SAFETY_POLICY_POINTS = [
  'Artreva encourages customers and artists to communicate exclusively through its internal messaging system.',
  'All artwork requests, quotations, payments, agreements, delivery confirmations, and disputes must remain within Artreva.',
  'Users who move conversations or transactions to WhatsApp, Instagram, telephone calls, or other external platforms do so at their own risk.',
  'Artreva cannot monitor, verify, or guarantee conversations, promises, payments, or agreements made outside its platform.',
  'Artreva cannot guarantee recovery of money, artwork, or other losses arising from unauthorized external transactions.',
  'Artreva\'s payment protection and dispute-resolution processes only apply to eligible transactions properly conducted through Artreva and its approved escrow payment system.'
];

function detectOffPlatformSolicitation(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return { flagged: false, matchedCategories: [], reminder: null };

  const matched = [];

  // External messaging platforms / social links
  if (/(whatsapp|whatapp|watsapp|wa\.me\/|chat\.whatsapp\.com|instagram|insta\b|\big\s*:|telegram|t\.me\/|snapchat|facebook\.com|fb\.me|dm\s+me\s+on|text\s+me\s+on|reach\s+me\s+on)/i.test(text)) {
    matched.push('external_platform');
  }

  // Phone numbers (Nigerian local/intl or generic 10-14 digit numbers, or explicit call/phone phrases with digits)
  if (/(?:\+?234[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}|\b0(?:70|80|81|90|91)\d[\s-]?\d{3}[\s-]?\d{4}\b|\b(?:\+?\d[\s-]?){10,14}\b)/.test(text)) {
    matched.push('phone_number');
  }

  // Email addresses
  if (/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i.test(text)) {
    matched.push('email_address');
  }

  // Social handles (@username)
  if (/(?:^|\s)@[a-z0-9._]{3,30}\b/i.test(text)) {
    matched.push('social_handle');
  }

  // External payment / bypassing Artreva escrow
  if (/(pay\s+(?:outside|directly|off[\s-]?platform|to\s+my\s+bank|via\s+transfer)|direct\s+(?:bank\s+)?transfer|send\s+(?:money|funds|payment)\s+(?:to|directly)|account\s+number\s+is|avoid\s+(?:commission|fee|escrow)|skip\s+escrow|\b(?:opay|palmpay|moniepoint|kuda)\b)/i.test(text)) {
    matched.push('external_payment_request');
  }

  if (matched.length === 0) {
    return { flagged: false, matchedCategories: [], reminder: null };
  }

  return {
    flagged: true,
    matchedCategories: matched,
    reminder: EXTERNAL_COMM_REMINDER
  };
}

async function hasUserAcknowledgedSafety(user) {
  if (!user || !user.id) return { acknowledged: false, policyVersion: POLICY_VERSION, acknowledgedAt: null };
  const settings = await ledgerStore.getSettings();
  const requiredVersion = settings.safetyPolicyVersion || POLICY_VERSION;

  const metaAck = user.user_metadata?.safety_policy_ack;
  if (metaAck && metaAck.version === requiredVersion && metaAck.acceptedAt) {
    return {
      acknowledged: true,
      policyVersion: requiredVersion,
      acknowledgedAt: metaAck.acceptedAt
    };
  }

  const acks = await ledgerStore.getSafetyAcknowledgements();
  const stored = acks[String(user.id)];
  if (stored && stored.policyVersion === requiredVersion) {
    return {
      acknowledged: true,
      policyVersion: requiredVersion,
      acknowledgedAt: stored.acknowledgedAt
    };
  }

  return {
    acknowledged: false,
    policyVersion: requiredVersion,
    acknowledgedAt: null
  };
}

async function saveUserSafetyAcknowledgement(userId, source = 'in_app', existingMeta = {}) {
  const settings = await ledgerStore.getSettings();
  const policyVersion = settings.safetyPolicyVersion || POLICY_VERSION;
  const entry = await ledgerStore.recordSafetyAcknowledgement(userId, policyVersion, source);

  if (supabaseAdmin.auth?.admin?.updateUserById) {
    try {
      await supabaseAdmin.auth.admin.updateUserById(userId, {
        user_metadata: {
          ...(existingMeta || {}),
          safety_policy_ack: {
            version: policyVersion,
            acceptedAt: entry.acknowledgedAt,
            source
          }
        }
      });
    } catch (_err) {}
  }

  await ledgerStore.appendAuditLog({
    action: 'safety_policy_acknowledged',
    actorId: userId,
    actorRole: 'user',
    details: { policyVersion, source }
  });

  return entry;
}

exports.POLICY_VERSION = POLICY_VERSION;
exports.EXTERNAL_COMM_REMINDER = EXTERNAL_COMM_REMINDER;
exports.SAFETY_POLICY_POINTS = SAFETY_POLICY_POINTS;
exports.detectOffPlatformSolicitation = detectOffPlatformSolicitation;
exports.hasUserAcknowledgedSafety = hasUserAcknowledgedSafety;
exports.saveUserSafetyAcknowledgement = saveUserSafetyAcknowledgement;

// @desc    Public safety policy text & version
// @route   GET /api/safety/policy
// @access  Public
exports.getPolicy = async (_req, res) => {
  const settings = await ledgerStore.getSettings();
  res.status(200).json({
    success: true,
    policyVersion: settings.safetyPolicyVersion || POLICY_VERSION,
    title: 'Stay Protected on Artreva — Off-Platform Communication & Transaction Policy',
    points: SAFETY_POLICY_POINTS,
    externalReminder: EXTERNAL_COMM_REMINDER
  });
};

// @desc    Check current signed-in user's safety acknowledgement status
// @route   GET /api/safety/status
// @access  Private
exports.getStatus = async (req, res) => {
  const ack = await hasUserAcknowledgedSafety(req.user);
  res.status(200).json({
    success: true,
    ...ack,
    points: SAFETY_POLICY_POINTS,
    externalReminder: EXTERNAL_COMM_REMINDER
  });
};

// @desc    Record current user's acknowledgement of the off-platform safety policy
// @route   POST /api/safety/acknowledge
// @access  Private
exports.acknowledgePolicy = async (req, res) => {
  try {
    const { accepted } = req.body || {};
    if (accepted !== true) {
      return res.status(400).json({
        success: false,
        message: 'You must confirm that you understand the off-platform communication and transaction policy.'
      });
    }

    const entry = await saveUserSafetyAcknowledgement(
      req.user.id,
      'in_app_gate',
      req.user.user_metadata || {}
    );

    res.status(200).json({
      success: true,
      message: 'Off-platform safety policy acknowledgement recorded.',
      acknowledged: true,
      policyVersion: entry.policyVersion,
      acknowledgedAt: entry.acknowledgedAt
    });
  } catch (error) {
    console.error('Acknowledge safety policy error:', error);
    res.status(500).json({
      success: false,
      message: 'Error saving safety policy acknowledgement'
    });
  }
};

// @desc    Report an account for off-platform solicitation or suspicious activity
// @route   POST /api/safety/reports
// @access  Private
exports.createReport = async (req, res) => {
  try {
    const { reportedUserId, reportedArtistId, reasonCategory, description, orderId } = req.body || {};
    const allowedCategories = [
      'external_payment_request',
      'off_platform_move',
      'bypass_escrow',
      'suspicious_fraudulent_activity',
      'other'
    ];

    if (!allowedCategories.includes(reasonCategory)) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid report reason'
      });
    }

    const cleanDescription = String(description || '').trim();
    if (cleanDescription.length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Please describe the issue with at least 10 characters'
      });
    }

    let targetUserId = String(reportedUserId || '').trim();
    let targetDisplayName = '';
    let targetRole = 'user';

    if (!targetUserId && reportedArtistId) {
      const { data: artist } = await supabaseAdmin
        .from('artists')
        .select('id, user_id, account_name')
        .eq('id', reportedArtistId)
        .single();
      if (artist) {
        targetUserId = artist.user_id;
        targetDisplayName = artist.account_name || 'Artist';
        targetRole = 'artist';
      }
    }

    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'Reported account is required'
      });
    }

    // If reportedUserId actually matched an artist.id, resolve it cleanly
    const { data: artistById } = await supabaseAdmin
      .from('artists')
      .select('id, user_id, account_name')
      .eq('id', targetUserId)
      .single();
    if (artistById?.user_id) {
      targetUserId = artistById.user_id;
      targetDisplayName = artistById.account_name || targetDisplayName;
      targetRole = 'artist';
    }

    if (targetUserId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'You cannot report your own account'
      });
    }

    if (!targetDisplayName) {
      const { data: prof } = await supabaseAdmin
        .from('user_profiles')
        .select('full_name, role')
        .eq('id', targetUserId)
        .single();
      if (prof) {
        targetDisplayName = prof.full_name || 'Artreva User';
        targetRole = prof.role || 'client';
      }
    }

    const reportRef = ledgerStore.generateReference('RPT');
    const report = {
      id: crypto.randomUUID(),
      reference: reportRef,
      reporterUserId: req.user.id,
      reporterName: req.user.user_metadata?.full_name || req.user.email || 'User',
      reportedUserId: targetUserId,
      reportedUserName: targetDisplayName || 'Artreva User',
      reportedUserRole: targetRole,
      orderId: orderId ? String(orderId) : null,
      reasonCategory,
      description: cleanDescription.slice(0, 1500),
      status: 'pending_review', // pending_review | investigating | warned | action_taken | dismissed
      adminNotes: '',
      reviewedByAdminId: null,
      reviewedAt: null,
      createdAt: new Date().toISOString()
    };

    await ledgerStore.mutateSafetyReports(async (reports) => {
      reports.unshift(report);
    });

    await ledgerStore.appendAuditLog({
      action: 'safety_report_submitted',
      actorId: req.user.id,
      actorRole: 'user',
      orderId: report.orderId,
      reference: reportRef,
      details: {
        reportedUserId: targetUserId,
        reasonCategory
      }
    });

    res.status(201).json({
      success: true,
      message: 'Report submitted safely to Artreva Admin for review.',
      report
    });
  } catch (error) {
    console.error('Create safety report error:', error);
    res.status(500).json({
      success: false,
      message: 'Error submitting safety report'
    });
  }
};

// @desc    Get current user's submitted safety reports
// @route   GET /api/safety/reports/my
// @access  Private
exports.getMyReports = async (req, res) => {
  try {
    const reports = await ledgerStore.getSafetyReports();
    const mine = reports.filter(r => r.reporterUserId === req.user.id);
    res.status(200).json({ success: true, reports: mine });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error loading your reports' });
  }
};

// @desc    Admin view all safety reports, policy flags, and acknowledgement audit info
// @route   GET /api/admin/safety/reports
// @access  Private (Admin)
exports.adminGetSafetyReports = async (_req, res) => {
  try {
    const [reports, acks, auditLogs, settings] = await Promise.all([
      ledgerStore.getSafetyReports(),
      ledgerStore.getSafetyAcknowledgements(),
      ledgerStore.getAuditLogs(300),
      ledgerStore.getSettings()
    ]);

    const policyFlags = auditLogs.filter(
      a => a.action === 'off_platform_solicitation_detected'
    );

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      policyVersion: settings.safetyPolicyVersion || POLICY_VERSION,
      reports,
      policyFlags,
      acknowledgementsCount: Object.keys(acks || {}).length,
      acknowledgements: Object.values(acks || {})
    });
  } catch (error) {
    console.error('Admin get safety reports error:', error);
    res.status(500).json({ success: false, message: 'Error loading safety reports' });
  }
};

// @desc    Admin reviews a safety report and optionally warns or suspends the reported account
// @route   PUT /api/admin/safety/reports/:id
// @access  Private (Admin)
exports.adminReviewSafetyReport = async (req, res) => {
  try {
    const reportId = req.params.id;
    const { status, adminNotes, actionTaken } = req.body || {};
    const allowedStatuses = ['investigating', 'warned', 'action_taken', 'dismissed'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid report review status'
      });
    }

    let updatedReport = null;
    await ledgerStore.mutateSafetyReports(async (reports) => {
      const idx = reports.findIndex(r => r.id === reportId || r.reference === reportId);
      if (idx === -1) return;
      reports[idx] = {
        ...reports[idx],
        status,
        adminNotes: String(adminNotes || '').trim().slice(0, 1200),
        actionTaken: actionTaken || null,
        reviewedByAdminId: req.admin?.id || req.user?.id || 'admin',
        reviewedAt: new Date().toISOString()
      };
      updatedReport = reports[idx];
    });

    if (!updatedReport) {
      return res.status(404).json({ success: false, message: 'Safety report not found' });
    }

    // Optional enforcement: suspend account if requested by admin (never suspend an admin)
    if (actionTaken === 'suspend_account' && updatedReport.reportedUserId) {
      const { data: adminRec } = await supabaseAdmin
        .from('admins')
        .select('id')
        .eq('id', updatedReport.reportedUserId)
        .single();

      if (!adminRec && supabaseAdmin.auth?.admin?.updateUserById) {
        try {
          const { data: usrData } = await supabaseAdmin.auth.admin.getUserById(updatedReport.reportedUserId);
          const curMeta = usrData?.user?.user_metadata || {};
          await supabaseAdmin.auth.admin.updateUserById(updatedReport.reportedUserId, {
            ban_duration: '876000h',
            user_metadata: {
              ...curMeta,
              account_status: 'suspended',
              safety_suspension_reason: updatedReport.adminNotes || 'Off-platform policy violation'
            }
          });
        } catch (err) {
          console.warn('Unable to suspend reported account:', err.message);
        }
      }
    } else if (actionTaken === 'send_warning' && updatedReport.reportedUserId) {
      await supabaseAdmin.from('messages').insert({
        recipient_id: updatedReport.reportedUserId,
        recipient_name: updatedReport.reportedUserName || 'User',
        sender_id: req.admin?.id || updatedReport.reportedUserId,
        sender_name: 'Artreva Trust & Safety',
        type: 'safety_warning',
        title: 'Official Platform Safety Warning',
        body: `Stay Protected on Artreva: Moving discussions, agreements, or payments outside Artreva is against platform policy and removes Artreva payment protection. ${updatedReport.adminNotes ? `Note: ${updatedReport.adminNotes}` : ''}`,
        is_read: false
      });
    }

    await ledgerStore.appendAuditLog({
      action: 'safety_report_reviewed',
      actorId: req.admin?.id || req.user?.id,
      actorRole: 'admin',
      reference: updatedReport.reference,
      details: {
        status,
        actionTaken: actionTaken || 'none',
        reportedUserId: updatedReport.reportedUserId
      }
    });

    res.status(200).json({
      success: true,
      message: 'Safety report updated.',
      report: updatedReport
    });
  } catch (error) {
    console.error('Admin review safety report error:', error);
    res.status(500).json({ success: false, message: 'Error updating safety report' });
  }
};
