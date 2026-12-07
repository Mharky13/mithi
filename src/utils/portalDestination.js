import { sellerApi } from '../api/auth';

const portalHomes = {
  logistics_staff: '/logistics/dashboard',
  rider: '/rider/dashboard',
  admin: '/admin/dashboard',
  seller: '/seller/dashboard',
  customer: '/home',
};

export async function signedInDestination(role) {
  if (role === 'seller') {
    const response = await sellerApi.store();
    return response.data?.store ? portalHomes.seller : '/seller/onboarding/shop';
  }
  if (!Object.hasOwn(portalHomes, role)) throw new Error('This account does not have a supported role.');
  return portalHomes[role];
}
