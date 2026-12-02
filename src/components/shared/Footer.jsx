import { Link } from 'react-router-dom';
import logoImg from '../../assets/shared/mithi-circlelogo.png';
import phoneImg from '../../assets/shared/phone.png';
import igImg    from '../../assets/shared/ig.png';
import fbImg    from '../../assets/shared/fb.png';

export default function Footer() {
  return (
    <footer>
      <div className="footer-columns">
        {/* About */}
        <div className="footer-about">
          <div className="footer-logo">
            <img src={logoImg} alt="" />
            <span>Mithi</span>
          </div>
          <p>Everything you need, all in one place. Browse, discover, and shop with Mithi.</p>
        </div>

        {/* About Mithi */}
        <nav aria-label="About Mithi">
          <h3>About Mithi</h3>
          <ul>
            <li><Link to="/home">About Us</Link></li>
            <li><Link to="/home">Categories</Link></li>
            <li><Link to="/profile">Sellers</Link></li>
            <li><Link to="/regional-finds">Regions</Link></li>
            <li><Link to="/vouchers">Promotions</Link></li>
            <li><Link to="/terms#terms">Terms &amp; Conditions</Link></li>
            <li><Link to="/terms#privacy">Privacy Policy</Link></li>
          </ul>
        </nav>

        {/* Customer Service */}
        <nav aria-label="Customer service">
          <h3>Customer Service</h3>
          <ul>
            <li><Link to="/notifications">Help Center</Link></li>
            <li><Link to="/purchase-history">Orders</Link></li>
            <li><Link to="/terms#shipping">Shipping &amp; Delivery</Link></li>
            <li><Link to="/terms#return">Returns &amp; Refunds</Link></li>
            <li><Link to="/notifications">Complaints</Link></li>
          </ul>
        </nav>

        {/* Address */}
        <div>
          <h3>Address</h3>
          <address>
            Olongapo City Sports Complex<br />
            Donor Street, East Tapinac,<br />
            Olongapo City, Zambales,<br />
            2200, Philippines
          </address>
        </div>
      </div>

      <div className="footer-bottom">
        <span>© 2026 Mithi. All Rights Reserved.</span>
        <div className="social">
          <a href="#" aria-label="Phone"><img src={phoneImg} alt="" /></a>
          <a href="#" aria-label="Instagram"><img src={igImg} alt="" /></a>
          <a href="#" aria-label="Facebook"><img src={fbImg} alt="" /></a>
        </div>
      </div>
    </footer>
  );
}
