import { VALID_MODULE_CODES } from '../../module/users/enums/module-code.enum';

const QUOTED_VALID_MODULES = VALID_MODULE_CODES.map((c) => `'${c}'`).join(', ');

export const TEAM_INTEGRITY_DIAGNOSTIC_QUERIES = Object.freeze({
  missingOrBlankUsername: `
    SELECT u."id", u."email", u."is_active", u."created_at", u."deleted_at"
    FROM "users" u
    WHERE u."username" IS NULL OR BTRIM(u."username") = '';
  `.trim(),

  duplicateUsernamesCaseInsensitive: `
    SELECT
      LOWER(u."username") AS normalized_username,
      COUNT(*)::int AS occurrences,
      ARRAY_AGG(u."id" ORDER BY u."created_at" ASC, u."id" ASC) AS user_ids
    FROM "users" u
    GROUP BY LOWER(u."username")
    HAVING COUNT(*) > 1;
  `.trim(),

  duplicateEmailsCaseInsensitive: `
    SELECT
      LOWER(u."email") AS normalized_email,
      COUNT(*)::int AS occurrences,
      ARRAY_AGG(u."id" ORDER BY u."created_at" ASC, u."id" ASC) AS user_ids
    FROM "users" u
    GROUP BY LOWER(u."email")
    HAVING COUNT(*) > 1;
  `.trim(),

  activeUsersWithoutValidRoles: `
    SELECT u."id", u."username", u."email", u."is_active", u."created_at"
    FROM "users" u
    LEFT JOIN "user_roles" ur ON ur."user_id" = u."id"
    LEFT JOIN "roles" r ON r."id" = ur."role_id" AND r."deleted_at" IS NULL
    WHERE u."deleted_at" IS NULL
    GROUP BY u."id", u."username", u."email", u."is_active", u."created_at"
    HAVING COUNT(r."id") = 0;
  `.trim(),

  invalidOrOrphanModulePermissions: `
    SELECT ump."id", ump."user_id", ump."module_code", ump."created_at"
    FROM "user_module_permissions" ump
    LEFT JOIN "users" u ON u."id" = ump."user_id"
    WHERE u."id" IS NULL
       OR ump."module_code" NOT IN (${QUOTED_VALID_MODULES});
  `.trim(),

  pendingFirstLoginOnboardingCandidates: `
    SELECT
      u."id",
      u."username",
      u."email",
      u."is_active",
      u."isBlocked",
      u."must_change_password",
      u."created_at",
      u."updated_at",
      COALESCE(
        ARRAY_AGG(DISTINCT r."name") FILTER (WHERE r."name" IS NOT NULL),
        '{}'
      ) AS role_names,
      COUNT(DISTINCT ump."module_code")::int AS assigned_module_count
    FROM "users" u
    LEFT JOIN "user_roles" ur ON ur."user_id" = u."id"
    LEFT JOIN "roles" r ON r."id" = ur."role_id" AND r."deleted_at" IS NULL
    LEFT JOIN "user_module_permissions" ump ON ump."user_id" = u."id"
    WHERE u."deleted_at" IS NULL
      AND u."must_change_password" = true
    GROUP BY
      u."id",
      u."username",
      u."email",
      u."is_active",
      u."isBlocked",
      u."must_change_password",
      u."created_at",
      u."updated_at"
    ORDER BY u."created_at" DESC, u."id" DESC;
  `.trim(),
});
