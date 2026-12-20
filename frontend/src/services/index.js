// One small service per backend resource. Each mirrors docs/api routes 1:1.
import api from "./api.js";

export const meService = {
    get: () => api.get("/me"),
    update: (body) => api.patch("/me", body),
    sendLocation: (lat, lng, config) => api.post("/me/location", { lat, lng }, config),
};

// Public, no login
export const statsService = {
    get: () => api.get("/stats", { public: true }),
};

export const placeService = {
    list: () => api.get("/places"),
};

export const boardService = {
    get: (at) => api.get("/board", { params: at }),
    integrity: () => api.get("/integrity"),
};

export const bundleService = {
    mine: () => api.get("/bundles/mine"),
    create: (body) => api.post("/bundles", body),
    adjust: (id, body) => api.post(`/bundles/${id}/adjust`, body),
    history: (id) => api.get(`/bundles/${id}/history`),
    claims: (id) => api.get(`/bundles/${id}/claims`),
};

export const needService = {
    mine: () => api.get("/needs/mine"),
    create: (body) => api.post("/needs", body),
    resetCode: (id) => api.post(`/needs/${id}/reset-code`, {}),
    update: (id, body) => api.patch(`/needs/${id}`, body),
    cancel: (id) => api.delete(`/needs/${id}`),
    claims: (id) => api.get(`/needs/${id}/claims`),
};

export const claimService = {
    mine: (config) => api.get("/claims/mine", config),
    create: (body) => api.post("/claims", body),
    cancel: (id) => api.post(`/claims/${id}/cancel`),
    pickup: (id, counted, code) => api.post(`/claims/${id}/pickup`, { counted, code }),
    deliver: (id, code) => api.post(`/claims/${id}/deliver`, { code }),
    resolve: (id, body) => api.post(`/claims/${id}/resolve`, body),
    confirmReturn: (id) => api.post(`/claims/${id}/confirm-return`),
    resetPickupCode: (id) => api.post(`/claims/${id}/reset-pickup-code`, {}),
    notDelivered: (id) => api.post(`/claims/${id}/not-delivered`, {}),
    rerouteOptions: (id, at) => api.get(`/claims/${id}/reroute-options`, { params: at ? { lat: at.lat, lng: at.lng } : {} }),
    returnItems: (id, code) => api.post(`/claims/${id}/return`, { code }),
    track: (id) => api.get(`/claims/${id}/track`),
};

export const notificationService = {
    list: (unread = false) => api.get("/notifications", { params: unread ? { unread: 1 } : {} }),
    markRead: (ids) => api.post("/notifications/read", ids ? { ids } : { all: true }),
};

export const demoService = {
    race: (body) => api.post("/demo/race", body),
};
