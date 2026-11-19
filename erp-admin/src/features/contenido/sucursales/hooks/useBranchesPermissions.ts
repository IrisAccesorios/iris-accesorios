
"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getUserPermissions } from "@/services/auth/permissions.service";

interface BranchesPermissionsState {
  isCheckingPermissions: boolean;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  permissionError: string;
}

export function useBranchesPermissions(): BranchesPermissionsState {
  const {
    user,
    isAuthenticated,
    isInitializing,
    mustChangePassword,
  } = useAuth();

  const [state, setState] = useState<BranchesPermissionsState>({
    isCheckingPermissions: true,
    canRead: false,
    canCreate: false,
    canUpdate: false,
    permissionError: "",
  });

  useEffect(() => {
    if (isInitializing) {
      setState({
        isCheckingPermissions: true,
        canRead: false,
        canCreate: false,
        canUpdate: false,
        permissionError: "",
      });
      return;
    }

    if (!isAuthenticated || !user || mustChangePassword) {
      setState({
        isCheckingPermissions: false,
        canRead: false,
        canCreate: false,
        canUpdate: false,
        permissionError: "No existe una sesión administrativa activa.",
      });
      return;
    }

    let isCancelled = false;

    setState({
      isCheckingPermissions: true,
      canRead: false,
      canCreate: false,
      canUpdate: false,
      permissionError: "",
    });

    void getUserPermissions(user.rol ?? "", user.permissions)
      .then((result) => {
        if (isCancelled) return;

        const permissions = result.permissions;

        setState({
          isCheckingPermissions: false,
          canRead: permissions.includes("branches:read"),
          canCreate: permissions.includes("branches:create"),
          canUpdate: permissions.includes("branches:update"),
          permissionError: "",
        });
      })
      .catch(() => {
        if (isCancelled) return;

        setState({
          isCheckingPermissions: false,
          canRead: false,
          canCreate: false,
          canUpdate: false,
          permissionError: "No fue posible verificar los permisos.",
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [isAuthenticated, isInitializing, mustChangePassword, user]);

  return state;
}
