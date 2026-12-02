import logoMark from '../../seller/images/mithi-circle-logo.png';

export default function SellerFooter() {
  return (
    <footer className="seller-footer">
      <img className="logo-mark size-24" src={logoMark} alt="" aria-hidden="true" width="64" height="64" />
      <p>Tara na, Sis! Small shop, big possibilities.</p>
    </footer>
  );
}
