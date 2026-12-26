import "@/styles/globals.css";
import { store } from '../config/redux/store.js';
import { Provider } from 'react-redux';
import { SocketProvider } from '@/context/SocketContext';

export default function App({ Component, pageProps }) {
  return (
    <Provider store={store}>
      <SocketProvider>
        <Component {...pageProps} />
      </SocketProvider>
    </Provider>
  );
}
