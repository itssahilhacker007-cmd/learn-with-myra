import React from 'react';
import { createRoot } from 'react-dom/client';
import { StudentApp } from './StudentApp';
import './student.css';
import './classroom/presentation/presentation.css';

createRoot(document.getElementById('root')!).render(<StudentApp />);
