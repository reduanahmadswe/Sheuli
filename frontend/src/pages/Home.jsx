import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import Overview from './Overview.jsx';
import Setup from './Setup.jsx';
import { tr } from '../lib/i18n.js';

// A new account is walked through setup once; everyone else sees Overview.
export default function Home() {
  const [state, setState] = useState({ loading: true, settings: null });

  useEffect(() => {
    let stopped = false;
    let tries = 0;
    let timer = null;
    const load = () =>
      api
        .get('/settings')
        .then(({ data }) => {
          if (!stopped) setState({ loading: false, settings: data.onboardingDone === false ? data : null });
        })
        .catch((err) => {
          if (stopped) return;
          // Right after sign up the assistant takes a few seconds to start.
          tries += 1;
          if (err.response?.status === 503 && tries < 30) timer = setTimeout(load, 2000);
          else setState({ loading: false, settings: null });
        });
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  if (state.loading) return <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>;
  if (state.settings) return <Setup settings={state.settings} onDone={() => setState({ loading: false, settings: null })} />;
  return <Overview />;
}
