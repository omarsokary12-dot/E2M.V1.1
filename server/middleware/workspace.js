// Requires a signed-in user with an active company membership. Loads the workspace context on req.
const { ApiError } = require('../supabase');
const { loadContext } = require('../db');
const { wrap } = require('../utils/async');

const requireWorkspace = wrap(async (req, res, next) => {
  const ctx = await loadContext(req);
  if (!ctx) throw new ApiError(403, 'Your account is not part of a company yet.');
  if (ctx.me.status !== 'active') throw new ApiError(403, 'Your access to this company is suspended.');
  req.ctx = ctx;
  req.workspaceId = ctx.workspaceId;
  next();
});

// Route guard: requires a permission key at the given level (owner always passes).
function requirePerm(key, level = 'view') {
  const { can } = require('../db');
  return (req, res, next) => {
    if (!can(req.ctx, key, level)) return next(new ApiError(403, 'You do not have permission to do that.'));
    next();
  };
}

module.exports = { requireWorkspace, requirePerm };
