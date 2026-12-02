import bagBlue from '../../seller/images/bag-blue.png';
import bagOrange from '../../seller/images/bag-orange.png';

export default function AuthShell({ page, children }) {
  return (
    <div className="seller-root" data-page={page} data-group="auth">
      <main className="auth-page">
        <div className="auth-bags" aria-hidden="true">
          <img className="bag-back" src={bagOrange} alt="" width="1000" height="798" />
          <img className="bag-blue" src={bagBlue} alt="" width="1000" height="798" />
          <img className="bag-orange" src={bagOrange} alt="" width="1000" height="798" />
        </div>
        <div className="auth-wrap">{children}</div>
      </main>
    </div>
  );
}
