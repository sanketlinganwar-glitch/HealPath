import React, { createContext, useContext, useState } from 'react';
import {
  login as apiLogin,
  logoutPatient as apiLogoutPatient,
  logoutStaff as apiLogoutStaff,
  patientGoogleLogin as apiPatientGoogleLogin,
  patientLogin as apiPatientLogin,
  requestPatientOtp as apiRequestPatientOtp,
  verifyPatientOtp as apiVerifyPatientOtp,
} from '../api/client';

const AuthContext = createContext(null);

function readStoredUser() {
  try {
    const saved = localStorage.getItem('healpath_user');
    return saved ? JSON.parse(saved) : null;
  } catch {
    localStorage.removeItem('healpath_user');
    localStorage.removeItem('healpath_token');
    return null;
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('healpath_token'));
  const [user, setUser] = useState(readStoredUser);

  const login = async (username, password) => {
    const res = await apiLogin(username, password);
    const userData = {
      id: res.user_id,
      username,
      role: res.role,
      name: res.name,
      doctor_id: res.doctor_id,
    };
    setToken(res.access_token);
    setUser(userData);
    localStorage.setItem('healpath_token', res.access_token);
    localStorage.setItem('healpath_user', JSON.stringify(userData));
    return userData;
  };

  const requestPatientOtp = async (phone, email = null) => {
    return apiRequestPatientOtp(phone, email);
  };

  const _persistPatientSession = (res) => {
    const userData = {
      username: `patient:${res.patient_id}`,
      role: 'patient',
      name: res.name,
      phone: res.phone,
      patient_id: res.patient_id,
      uhid: res.uhid,
    };
    setToken(res.access_token);
    setUser(userData);
    localStorage.setItem('healpath_token', res.access_token);
    localStorage.setItem('healpath_user', JSON.stringify(userData));
    return userData;
  };

  const verifyPatientOtp = async (phone, otp, name = null) => {
    const res = await apiVerifyPatientOtp(phone, otp, name);
    return _persistPatientSession(res);
  };

  const patientLogin = async (phone, otp) => {
    const res = await apiPatientLogin(phone, otp);
    return _persistPatientSession(res);
  };

  const loginPatientWithGoogle = async (credential, phone = null) => {
    const res = await apiPatientGoogleLogin(credential, phone);
    if (res.access_token) {
      return { status: 'authenticated', user: _persistPatientSession(res) };
    }
    return res;
  };

  const logout = (skipServerLogout = false) => {
    const activeRole = user?.role;
    const activeToken = localStorage.getItem('healpath_token');
    if (activeToken && !skipServerLogout) {
      const req = activeRole === 'patient' ? apiLogoutPatient(false) : apiLogoutStaff(false);
      Promise.resolve(req).catch(() => {});
    }
    setToken(null);
    setUser(null);
    localStorage.removeItem('healpath_token');
    localStorage.removeItem('healpath_user');
    localStorage.removeItem('healpath_ai_conv_id');
    localStorage.removeItem('healpath_voice_page_cid');
  };

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        login,
        requestPatientOtp,
        verifyPatientOtp,
        patientLogin,
        loginPatientWithGoogle,
        logout,
        isAuthenticated: !!token && !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
