import type {
  AccountActionPermissions,
  AccountMenuPermissions,
  AccountPermissions,
  UserAccount
} from '../types';

export function getDefaultPermissionsForRole(roleRaw: string): AccountPermissions {
  const roleLower = String(roleRaw || 'User').trim().toLowerCase();

  if (roleLower === 'superadmin') {
    return {
      menus: {
        dasbor: true,
        mutasiKas: true,
        bukuHutang: true,
        dataKaryawan: true,
        assetBarang: true,
        waSetting: true,
        monitoring: true
      },
      actions: {
        createTransaction: true,
        deleteTransaction: true,
        manageEmployees: true,
        manageDebts: true,
        manageAssets: true,
        disposeAssets: true,
        exportMysql: true
      }
    };
  }

  if (roleLower === 'monitoring') {
    return {
      menus: {
        dasbor: false,
        mutasiKas: false,
        bukuHutang: false,
        dataKaryawan: false,
        assetBarang: false,
        waSetting: false,
        monitoring: true
      },
      actions: {
        createTransaction: false,
        deleteTransaction: false,
        manageEmployees: false,
        manageDebts: false,
        manageAssets: false,
        disposeAssets: false,
        exportMysql: false
      }
    };
  }

  if (roleLower === 'admin') {
    return {
      menus: {
        dasbor: true,
        mutasiKas: true,
        bukuHutang: true,
        dataKaryawan: true,
        assetBarang: true,
        waSetting: true,
        monitoring: false
      },
      actions: {
        createTransaction: true,
        deleteTransaction: true,
        manageEmployees: true,
        manageDebts: true,
        manageAssets: true,
        disposeAssets: true,
        exportMysql: true
      }
    };
  }

  return {
    menus: {
      dasbor: true,
      mutasiKas: true,
      bukuHutang: true,
      dataKaryawan: true,
      assetBarang: true,
      waSetting: false,
      monitoring: false
    },
    actions: {
      createTransaction: false,
      deleteTransaction: false,
      manageEmployees: false,
      manageDebts: false,
      manageAssets: false,
      disposeAssets: false,
      exportMysql: false
    }
  };
}

export function resolveAccountPermissions(
  roleRaw: string,
  rawPermissions?: Partial<AccountPermissions> | null
): AccountPermissions {
  const roleLower = String(roleRaw || 'User').trim().toLowerCase();
  const base = getDefaultPermissionsForRole(roleRaw);
  if (roleLower === 'superadmin') {
    return base;
  }
  if (!rawPermissions || typeof rawPermissions !== 'object') {
    return base;
  }

  const rawMenus: Partial<AccountMenuPermissions> =
    rawPermissions.menus && typeof rawPermissions.menus === 'object' ? rawPermissions.menus : {};
  const rawActions: Partial<AccountActionPermissions> =
    rawPermissions.actions && typeof rawPermissions.actions === 'object' ? rawPermissions.actions : {};

  return {
    menus: {
      dasbor: typeof rawMenus.dasbor === 'boolean' ? rawMenus.dasbor : base.menus.dasbor,
      mutasiKas: typeof rawMenus.mutasiKas === 'boolean' ? rawMenus.mutasiKas : base.menus.mutasiKas,
      bukuHutang: typeof rawMenus.bukuHutang === 'boolean' ? rawMenus.bukuHutang : base.menus.bukuHutang,
      dataKaryawan: typeof rawMenus.dataKaryawan === 'boolean' ? rawMenus.dataKaryawan : base.menus.dataKaryawan,
      assetBarang: typeof rawMenus.assetBarang === 'boolean' ? rawMenus.assetBarang : base.menus.assetBarang,
      waSetting: typeof rawMenus.waSetting === 'boolean' ? rawMenus.waSetting : base.menus.waSetting,
      monitoring: typeof rawMenus.monitoring === 'boolean' ? rawMenus.monitoring : base.menus.monitoring
    },
    actions: {
      createTransaction:
        typeof rawActions.createTransaction === 'boolean'
          ? rawActions.createTransaction
          : base.actions.createTransaction,
      deleteTransaction:
        typeof rawActions.deleteTransaction === 'boolean'
          ? rawActions.deleteTransaction
          : base.actions.deleteTransaction,
      manageEmployees:
        typeof rawActions.manageEmployees === 'boolean'
          ? rawActions.manageEmployees
          : base.actions.manageEmployees,
      manageDebts:
        typeof rawActions.manageDebts === 'boolean' ? rawActions.manageDebts : base.actions.manageDebts,
      manageAssets:
        typeof rawActions.manageAssets === 'boolean' ? rawActions.manageAssets : base.actions.manageAssets,
      disposeAssets:
        typeof rawActions.disposeAssets === 'boolean' ? rawActions.disposeAssets : base.actions.disposeAssets,
      exportMysql:
        typeof rawActions.exportMysql === 'boolean' ? rawActions.exportMysql : base.actions.exportMysql
    }
  };
}

export function isSuperadminUser(user?: Pick<UserAccount, 'role'> | null): boolean {
  return String(user?.role || '').trim().toLowerCase() === 'superadmin';
}

export function isMonitoringUser(user?: Pick<UserAccount, 'role'> | null): boolean {
  return String(user?.role || '').trim().toLowerCase() === 'monitoring';
}

export function canAccessMenu(
  user: Pick<UserAccount, 'role' | 'permissions'> | null | undefined,
  menuKey: keyof AccountMenuPermissions
): boolean {
  if (!user) return false;
  if (isSuperadminUser(user)) return true;
  const resolved = resolveAccountPermissions(user.role, user.permissions);
  return resolved.menus[menuKey];
}

export function canPerformAction(
  user: Pick<UserAccount, 'role' | 'permissions'> | null | undefined,
  actionKey: keyof AccountActionPermissions
): boolean {
  if (!user) return false;
  if (isSuperadminUser(user)) return true;
  const resolved = resolveAccountPermissions(user.role, user.permissions);
  return resolved.actions[actionKey];
}
