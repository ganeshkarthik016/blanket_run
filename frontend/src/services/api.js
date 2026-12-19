import axios from "axios";
import { fetchAuthSession } from "aws-amplify/auth";
import conf from "../conf/conf.js";
import { mockAdapter } from "../mocks/handlers.js";
import { isDevAuth, getDevUser } from "../auth/session.js";

const api = axios.create({ baseURL: conf.apiURL });

// VITE_USE_MOCKS=true: no backend needed, answers come from src/mocks
if (conf.useMocks) api.defaults.adapter = mockAdapter(getDevUser);

api.interceptors.request.use(async (config) => {
    if (conf.useMocks) return config;

    if (isDevAuth()) {
        config.headers["x-dev-user"] = getDevUser();
        return config;
    }

    // Public pages (Impact) work signed out: no token, no Authorization header
    if (config.public) return config;

    const { tokens } = await fetchAuthSession();
    if (!tokens?.idToken) throw new axios.AxiosError("Sign in required", "NO_SESSION", config);
    config.headers.Authorization = `Bearer ${tokens.idToken.toString()}`;
    return config;
});

// Success: return data directly. Error: { success, message, code, errors } on error.api
api.interceptors.response.use(
    (response) => response.data?.data,
    (error) => {
        error.api = error.response?.data || { success: false, code: "NETWORK", message: "Network error", errors: [] };
        return Promise.reject(error);
    },
);

export default api;
